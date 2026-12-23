import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

async function unusedPort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()));
  return port;
}

async function start(dbPath, port) {
  const process = spawn('dotnet', [resolve('api\\bin\\Debug\\net10.0\\BoraFrango.Api.dll')], {
    env: {
      ...globalThis.process.env,
      ASPNETCORE_ENVIRONMENT: 'Development',
      ASPNETCORE_URLS: `http://127.0.0.1:${port}`,
      Auth__DevLogin: 'true',
      ConnectionStrings__Default: `Data Source=${dbPath}`
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  process.stdout.on('data', data => { output += data; });
  process.stderr.on('data', data => { output += data; });
  const origin = `http://127.0.0.1:${port}`;
  let lastError;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (process.exitCode !== null) throw new Error(`API exited during startup: ${output}`);
    try {
      if ((await fetch(`${origin}/api/health`)).ok) return { process, origin };
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 100));
  }
  process.kill();
  throw new Error(`API did not start: ${output}`, { cause: lastError });
}

async function stop(process) {
  if (process.exitCode === null) {
    process.kill();
    await once(process, 'exit');
  }
}

async function login(origin, name) {
  const response = await fetch(`${origin}/auth/dev-login?email=${name}%40example.test&name=${name}`, { redirect: 'manual' });
  assert.equal(response.status, 302);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  const me = await fetch(`${origin}/api/me`, { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  return { cookie, ...(await me.json()) };
}

function request(origin, path, cookie, method = 'GET', body, extraHeaders = {}) {
  return fetch(`${origin}${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...extraHeaders
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

test('social privacy and follows survive an existing-database upgrade', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bora-social-test-'));
  const dbPath = join(directory, 'test.db');
  const port = await unusedPort();
  let server;
  try {
    server = await start(dbPath, port);
    const alice = await login(server.origin, 'Alice');
    await stop(server.process);
    server = undefined;

    const database = new DatabaseSync(dbPath);
    database.exec('DROP TABLE "WorkoutShares"; DROP TABLE "CatalogSubscriptions"; DROP TABLE "CatalogShares"; DROP TABLE "SocialFollows"; DROP TABLE "SocialProfiles";');
    database.close();

    server = await start(dbPath, port);
    const bob = await login(server.origin, 'Bob');
    const carol = await login(server.origin, 'Carol');
    const upgradedAlice = await login(server.origin, 'Alice');
    assert.equal(upgradedAlice.id, alice.id);

    const sharedWorkout = {
      kind: 'strength', catalogName: 'Treino', endedAt: '2025-01-01T10:00:00Z',
      groups: [{ id: 'group', name: 'Peito', regions: ['Superior'] }],
      trainingGroupIds: ['group'],
      exercises: [{
        exercise: { id: 'exercise', name: 'Supino', trainingGroupIds: ['group'], targetRegions: ['Superior'],
          muscleGroups: ['chest'], movement: 'push', equipment: null, equipmentCategory: null,
          imageDataUrl: 'private exercise image' },
        seriesCount: 3, maxWeight: 40, note: 'private exercise note'
      }],
      cardio: null, note: 'private session note', imageIds: ['private photo']
    };
    assert.equal((await request(server.origin, '/api/workout-shares/', null, 'POST', sharedWorkout)).status, 401);
    const workoutShareResponse = await request(server.origin, '/api/workout-shares/', upgradedAlice.cookie, 'POST', sharedWorkout);
    assert.equal(workoutShareResponse.status, 200);
    const workoutShareId = (await workoutShareResponse.json()).id;
    assert.equal((await request(server.origin, `/api/workout-shares/${workoutShareId}`)).status, 401);
    const sharedCopy = await (await request(server.origin, `/api/workout-shares/${workoutShareId}`, bob.cookie)).json();
    assert.equal(sharedCopy.ownerId, alice.id);
    assert.equal(sharedCopy.content.exercises[0].seriesCount, 3);
    assert.equal(sharedCopy.content.exercises[0].maxWeight, 40);
    assert.doesNotMatch(JSON.stringify(sharedCopy), /private/);
    assert.equal((await request(server.origin, '/api/workout-shares/', bob.cookie, 'POST', {
      ...sharedWorkout, exercises: [{ ...sharedWorkout.exercises[0], maxWeight: -1 }]
    })).status, 400);
    assert.equal((await request(server.origin, '/api/workout-shares/', bob.cookie, 'POST', {
      ...sharedWorkout, trainingGroupIds: ['missing']
    })).status, 400);
    assert.equal((await request(server.origin, `/api/workout-shares/${workoutShareId}`, bob.cookie, 'DELETE')).status, 404);
    assert.equal((await request(server.origin, `/api/workout-shares/${workoutShareId}`, upgradedAlice.cookie, 'DELETE')).status, 204);
    assert.equal((await request(server.origin, `/api/workout-shares/${workoutShareId}`, bob.cookie)).status, 404);

    assert.equal((await request(server.origin, '/api/social/people')).status, 401);
    assert.equal((await request(server.origin, '/api/social/privacy', upgradedAlice.cookie, 'PUT', { isPrivate: true })).status, 204);
    const workout = {
      id: 'private-workout', status: 'completed', endedAt: '2025-01-01T10:00:00Z',
      trainingGroupIds: ['followed-group'], trainingGroupNames: ['Peito'],
      note: 'private note', imageIds: ['private-photo'],
      exercises: [{
        id: 'entry-1', exerciseId: 'old-id', exerciseSnapshot: { id: 'old-id', name: 'Original exercise', imageDataUrl: 'private-image' },
        seriesCount: 3, maxWeight: 40, note: 'private exercise note'
      }]
    };
    assert.equal((await request(server.origin, '/api/sync/workout/private-workout', upgradedAlice.cookie, 'PUT', workout)).status, 204);
    const profile = await (await request(server.origin, `/api/social/profiles/${alice.id}`)).json();
    assert.deepEqual(profile, { id: alice.id, name: 'Alice', isPrivate: true, relationship: null });
    assert.equal((await request(server.origin, `/api/social/follows/${alice.id}`, bob.cookie, 'POST')).status, 204);
    assert.equal((await (await request(server.origin, `/api/social/profiles/${alice.id}`, bob.cookie)).json()).relationship, 'pending');
    assert.deepEqual(await (await request(server.origin, '/api/social/feed', bob.cookie)).json(), []);
    assert.equal((await request(server.origin, '/api/social/feed')).status, 401);
    assert.deepEqual(await (await request(server.origin, '/api/social/requests', upgradedAlice.cookie)).json(), [{ id: bob.id, name: 'Bob' }]);
    assert.equal((await request(server.origin, `/api/social/requests/${bob.id}/approve`, carol.cookie, 'POST')).status, 404);
    assert.equal((await request(server.origin, `/api/social/requests/${bob.id}/approve`, upgradedAlice.cookie, 'POST')).status, 204);
    assert.equal((await (await request(server.origin, `/api/social/profiles/${alice.id}`, bob.cookie)).json()).relationship, 'following');
    const feed = await (await request(server.origin, '/api/social/feed', bob.cookie)).json();
    assert.equal(feed.length, 1);
    assert.equal(feed[0].exercises[0].name, 'Original exercise');
    assert.deepEqual(feed[0].groups, ['Peito']);
    assert.equal(feed[0].exercises[0].sets, 3);
    assert.equal(feed[0].exercises[0].maxWeight, 40);
    assert.doesNotMatch(JSON.stringify(feed), /private note|private-photo|private-image|private exercise note/);
    assert.equal((await request(server.origin, '/api/sync/workout/private-workout', upgradedAlice.cookie, 'PUT',
      { ...workout, trainingGroupNames: ['Novo nome'] })).status, 204);
    assert.deepEqual((await (await request(server.origin, '/api/social/feed', bob.cookie)).json())[0].groups, ['Peito']);
    for (const [id, endedAt] of [
      ['week-2', '2025-01-06T10:00:00Z'],
      ['week-3', '2025-01-13T10:00:00Z'],
      ['week-4', '2025-01-20T10:00:00Z']
    ]) {
      assert.equal((await request(server.origin, `/api/sync/workout/${id}`, upgradedAlice.cookie, 'PUT',
        { id, status: 'completed', endedAt, exercises: [] })).status, 204);
    }
    let updatedFeed = await (await request(server.origin, '/api/social/feed', bob.cookie)).json();
    assert.equal(updatedFeed.filter(post => post.kind === 'streak' && post.weeks === 4).length, 1);
    assert.deepEqual(await (await request(server.origin, '/api/social/feed', carol.cookie)).json(), []);
    assert.equal((await request(server.origin, '/api/sync/workout/week-3', upgradedAlice.cookie, 'DELETE')).status, 204);
    updatedFeed = await (await request(server.origin, '/api/social/feed', bob.cookie)).json();
    assert.equal(updatedFeed.filter(post => post.kind === 'streak').length, 0);
    assert.equal((await request(server.origin, `/api/social/follows/${alice.id}`, bob.cookie, 'DELETE')).status, 204);
    assert.equal((await (await request(server.origin, `/api/social/profiles/${alice.id}`, bob.cookie)).json()).relationship, null);
    assert.deepEqual(await (await request(server.origin, '/api/social/feed', bob.cookie)).json(), []);
    assert.equal((await request(server.origin, `/api/social/follows/${alice.id}`, upgradedAlice.cookie, 'POST')).status, 400);

    const catalog = {
      catalog: { id: 'my-catalog', name: 'Treino', gymNames: ['Academia'], exerciseIds: ['exercise-1'] },
      groups: [{ id: 'group-1', name: 'Peito', regions: ['Superior'], createdAt: '2025-01-01', custom: true }],
      exercises: [{
        id: 'exercise-1', name: 'Supino', trainingGroupIds: ['group-1'], targetRegions: ['Superior'],
        muscleGroups: ['chest'], movement: 'push', custom: true,
        imageDataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
      }]
    };
    assert.equal((await request(server.origin, '/api/catalog-shares/')).status, 401);
    const publish = await request(server.origin, '/api/catalog-shares/', upgradedAlice.cookie, 'POST', catalog);
    assert.equal(publish.status, 200);
    const shareId = (await publish.json()).id;
    let ownFeed = await (await request(server.origin, '/api/social/feed', upgradedAlice.cookie)).json();
    assert.ok(ownFeed.some(post => post.kind === 'catalog' && post.catalogId === shareId && post.catalogName === 'Treino'));
    assert.deepEqual(await (await request(server.origin, '/api/social/feed', bob.cookie)).json(), []);
    const repeatedPublish = await request(server.origin, '/api/catalog-shares/', upgradedAlice.cookie, 'POST', catalog);
    assert.equal(repeatedPublish.status, 200);
    assert.equal((await repeatedPublish.json()).id, shareId);
    const emptyCatalog = { catalog: { id: 'empty-catalog', name: 'Novo', gymNames: [], exerciseIds: [] }, exercises: [], groups: [] };
    const emptyShare = await request(server.origin, '/api/catalog-shares/', upgradedAlice.cookie, 'POST', emptyCatalog);
    assert.equal(emptyShare.status, 200);
    assert.equal((await (await request(server.origin, `/api/catalog-shares/${(await emptyShare.json()).id}`, bob.cookie)).json()).content.exercises.length, 0);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`)).status, 401);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, bob.cookie, 'PUT', catalog)).status, 404);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}/follow`, bob.cookie, 'POST')).status, 204);
    const followedShare = await (await request(server.origin, `/api/catalog-shares/${shareId}`, bob.cookie)).json();
    assert.equal(followedShare.content.exercises[0].imageDataUrl, catalog.exercises[0].imageDataUrl);
    const syncedCatalog = { ...catalog.catalog, order: 0, createdAt: '2025-01-01' };
    const shareRevision = { 'X-InfoGym-Catalog-Revision': '2' };
    assert.equal((await request(server.origin, '/api/sync/catalog/my-catalog', upgradedAlice.cookie, 'PUT',
      { entity: syncedCatalog, previous: null }, shareRevision)).status, 204);
    const changedCatalog = { ...syncedCatalog, name: 'Outro dispositivo' };
    assert.equal((await request(server.origin, '/api/sync/catalog/my-catalog', upgradedAlice.cookie, 'PUT',
      { entity: changedCatalog, previous: syncedCatalog }, shareRevision)).status, 204);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, upgradedAlice.cookie, 'PUT', catalog)).status, 409);
    assert.equal((await (await request(server.origin, '/api/catalog-shares/subscriptions', bob.cookie)).json())[0].content.catalog.name, 'Treino');
    assert.equal((await request(server.origin, '/api/sync/catalog/my-catalog', upgradedAlice.cookie, 'PUT',
      { entity: syncedCatalog, previous: changedCatalog }, shareRevision)).status, 204);
    const syncedExercise = { ...catalog.exercises[0] };
    const exerciseRevision = { 'X-InfoGym-Exercise-Revision': '2' };
    assert.equal((await request(server.origin, '/api/sync/exercise/exercise-1', upgradedAlice.cookie, 'PUT',
      { entity: syncedExercise, previous: null }, exerciseRevision)).status, 204);
    const changedExercise = { ...syncedExercise, name: 'Novo supino' };
    assert.equal((await request(server.origin, '/api/sync/exercise/exercise-1', upgradedAlice.cookie, 'PUT',
      { entity: changedExercise, previous: syncedExercise }, exerciseRevision)).status, 204);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, upgradedAlice.cookie, 'PUT', catalog)).status, 409);
    catalog.exercises[0] = changedExercise;
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, upgradedAlice.cookie, 'PUT', catalog)).status, 204);
    let subscriptions = await (await request(server.origin, '/api/catalog-shares/subscriptions', bob.cookie)).json();
    assert.equal(subscriptions[0].content.exercises[0].name, 'Novo supino');
    const followedWorkout = { id: 'followed-workout', catalogId: `followed-${shareId}`, exercises: [] };
    const unrelatedWorkout = { id: 'unrelated-workout', catalogId: 'other', exercises: [] };
    assert.equal((await request(server.origin, '/api/sync/workout/followed-workout', bob.cookie, 'PUT', followedWorkout)).status, 204);
    assert.equal((await request(server.origin, '/api/sync/workout/unrelated-workout', bob.cookie, 'PUT', unrelatedWorkout)).status, 204);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, upgradedAlice.cookie, 'DELETE')).status, 204);
    const bobRecords = await (await request(server.origin, '/api/sync', bob.cookie)).json();
    assert.equal(bobRecords.find(item => item.entityId === 'followed-workout').deleted, true);
    assert.equal(bobRecords.find(item => item.entityId === 'unrelated-workout').deleted, false);
    assert.equal((await request(server.origin, '/api/sync/workout/followed-workout', bob.cookie, 'PUT', followedWorkout)).status, 409);
    assert.equal((await request(server.origin, '/api/sync/workout/offline-workout', bob.cookie, 'PUT',
      { ...followedWorkout, id: 'offline-workout' })).status, 409);
    ownFeed = await (await request(server.origin, '/api/social/feed', upgradedAlice.cookie)).json();
    assert.ok(!ownFeed.some(post => post.catalogId === shareId));
    subscriptions = await (await request(server.origin, '/api/catalog-shares/subscriptions', bob.cookie)).json();
    assert.equal(subscriptions[0].active, false);
    assert.equal(subscriptions[0].content, null);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, carol.cookie)).status, 404);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, upgradedAlice.cookie, 'PUT', catalog)).status, 409);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}/follow`, bob.cookie, 'DELETE')).status, 204);
    assert.equal((await request(server.origin, `/api/catalog-shares/${shareId}`, bob.cookie)).status, 404);
    assert.equal((await request(server.origin, '/api/sync/catalog/my-catalog', upgradedAlice.cookie, 'PUT',
      { entity: changedCatalog, previous: syncedCatalog }, shareRevision)).status, 204);
    assert.equal((await request(server.origin, '/api/catalog-shares/', upgradedAlice.cookie, 'POST', catalog)).status, 409);
    assert.equal((await request(server.origin, '/api/sync/catalog/my-catalog', upgradedAlice.cookie, 'PUT',
      { entity: syncedCatalog, previous: changedCatalog }, shareRevision)).status, 204);
    assert.equal((await request(server.origin, '/api/catalog-shares/', upgradedAlice.cookie, 'POST', catalog)).status, 200);
    catalog.exercises[0].imageDataUrl = 'data:image/gif;base64,ZmFrZQ==';
    assert.equal((await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', catalog)).status, 400);
    catalog.exercises[0].imageDataUrl = 'data:image/png;base64,ZmFrZQ==';
    assert.equal((await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', catalog)).status, 400);
    const adductorCatalog = structuredClone(catalog);
    delete adductorCatalog.exercises[0].imageDataUrl;
    adductorCatalog.exercises[0].name = 'Cadeira adutora';
    adductorCatalog.exercises[0].muscleGroups = ['adductors'];
    adductorCatalog.catalog.optionalExerciseIds = ['exercise-1'];
    const adductorShare = await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', adductorCatalog);
    assert.equal(adductorShare.status, 200);
    const adductorId = (await adductorShare.json()).id;
    const adductorDownload = await (await request(server.origin, `/api/catalog-shares/${adductorId}`, carol.cookie)).json();
    assert.deepEqual(adductorDownload.content.catalog.optionalExerciseIds, ['exercise-1']);
    const invalidOptional = structuredClone(adductorCatalog);
    invalidOptional.catalog.id = 'invalid-optional';
    invalidOptional.catalog.optionalExerciseIds = ['missing'];
    assert.equal((await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', invalidOptional)).status, 400);
    invalidOptional.catalog.optionalExerciseIds = ['exercise-1', 'exercise-1'];
    assert.equal((await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', invalidOptional)).status, 400);
    const unclassifiedCatalog = structuredClone(adductorCatalog);
    unclassifiedCatalog.catalog.id = 'unclassified-catalog';
    unclassifiedCatalog.exercises[0].muscleGroups = [];
    unclassifiedCatalog.exercises[0].movement = 'unclassified';
    const unclassifiedShare = await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', unclassifiedCatalog);
    assert.equal(unclassifiedShare.status, 200);
    const unclassifiedId = (await unclassifiedShare.json()).id;
    const unclassifiedDownload = await (await request(server.origin, `/api/catalog-shares/${unclassifiedId}`, carol.cookie)).json();
    assert.deepEqual(unclassifiedDownload.content.exercises[0].muscleGroups, []);
    assert.equal(unclassifiedDownload.content.exercises[0].movement, 'unclassified');
    unclassifiedCatalog.catalog.id = 'invalid-unclassified';
    unclassifiedCatalog.exercises[0].movement = 'push';
    assert.equal((await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', unclassifiedCatalog)).status, 400);
    const newGroup = { id: 'migration-test-group', name: 'Bíceps', regions: ['Braquial'], createdAt: '2025-01-01', custom: true };
    const groupPath = '/api/sync/training-group/migration-test-group';
    const createOnly = { 'X-InfoGym-Training-Group-Create': '1' };
    assert.equal((await request(server.origin, groupPath, bob.cookie, 'PUT', newGroup, createOnly)).status, 204);
    assert.equal((await request(server.origin, groupPath, bob.cookie, 'PUT', newGroup, createOnly)).status, 204);
    assert.equal((await request(server.origin, groupPath, bob.cookie, 'PUT', { ...newGroup, name: 'Modificado' })).status, 204);
    assert.equal((await request(server.origin, groupPath, bob.cookie, 'PUT', newGroup, createOnly)).status, 409);
    assert.equal((await request(server.origin, groupPath, bob.cookie, 'DELETE')).status, 204);
    assert.equal((await request(server.origin, groupPath, bob.cookie, 'PUT', newGroup, createOnly)).status, 409);

    const animationSource = await readFile(resolve('src\\app\\core\\frango-essencial-animations.ts'), 'utf8');
    const benchSource = await readFile(resolve('src\\app\\core\\frango-essencial-bench-gif.ts'), 'utf8');
    const bundled = JSON.parse(animationSource.match(/const bundledAnimations[^=]*= (\{[\s\S]*?\n\});/)[1]);
    const images = {
      ...bundled,
      'frango-essencial-exercise-5': benchSource.match(/data:image\/gif;base64,[A-Za-z0-9+/=]+/)[0]
    };
    assert.equal(Object.keys(images).length, 48);
    const exercises = Array.from({ length: 49 }, (_, index) => {
      const id = `frango-essencial-exercise-${index + 1}`;
      return {
        id, name: `Exercício ${index + 1}`, muscleGroups: ['chest'], movement: 'push',
        ...(images[id] ? { imageDataUrl: images[id] } : {})
      };
    });
    const animatedCatalog = {
      catalog: { id: 'essential-animations', name: 'Frango Essencial', gymNames: [],
        exerciseIds: exercises.map(exercise => exercise.id) },
      groups: [],
      exercises
    };
    assert.ok(Buffer.byteLength(JSON.stringify(animatedCatalog)) < 8 * 1024 * 1024);
    const animatedShare = await request(server.origin, '/api/catalog-shares/', bob.cookie, 'POST', animatedCatalog);
    assert.equal(animatedShare.status, 200);
    const animatedShareId = (await animatedShare.json()).id;
    const downloaded = await (await request(server.origin, `/api/catalog-shares/${animatedShareId}`, carol.cookie)).json();
    assert.deepEqual(downloaded.content.exercises.map(exercise => ({
      id: exercise.id, imageDataUrl: exercise.imageDataUrl
    })), exercises.map(exercise => ({
      id: exercise.id, imageDataUrl: exercise.imageDataUrl ?? null
    })));

    const catalogRevision = { 'X-InfoGym-Catalog-Revision': '2' };
    const catalogBase = {
      id: 'revision-catalog', name: 'Original', gymNames: [], exerciseIds: [], order: 0, createdAt: '2025-01-01'
    };
    const catalogA = { ...catalogBase, name: 'Device A' };
    const catalogB = { ...catalogBase, gymNames: ['Device B'] };
    const catalogPath = '/api/sync/catalog/revision-catalog';
    assert.equal((await request(server.origin, catalogPath, upgradedAlice.cookie, 'PUT',
      { entity: catalogBase, previous: null }, catalogRevision)).status, 204);
    assert.equal((await request(server.origin, catalogPath, upgradedAlice.cookie, 'PUT',
      { entity: catalogA, previous: catalogBase }, catalogRevision)).status, 204);
    assert.equal((await request(server.origin, catalogPath, upgradedAlice.cookie, 'PUT',
      { entity: catalogB, previous: catalogBase }, catalogRevision)).status, 409);
    assert.equal((await request(server.origin, catalogPath, upgradedAlice.cookie, 'PUT', catalogB)).status, 409);
    const catalogRecords = await (await request(server.origin, '/api/sync', upgradedAlice.cookie)).json();
    assert.deepEqual(catalogRecords.find(item => item.entityId === catalogBase.id).payload, catalogA);
    const tombstoneDb = new DatabaseSync(dbPath);
    tombstoneDb.prepare('INSERT INTO "SyncRecords" ("UserId", "Kind", "EntityId", "Json", "UpdatedAt", "Deleted") VALUES (?, ?, ?, ?, ?, 1)')
      .run(alice.id, 'catalog', 'deleted-catalog', '{}', '2025-01-02T10:00:00+00:00');
    tombstoneDb.close();
    assert.equal((await request(server.origin, '/api/sync/catalog/deleted-catalog', upgradedAlice.cookie, 'PUT',
      { entity: { ...catalogBase, id: 'deleted-catalog' }, previous: null }, catalogRevision)).status, 409);

    const legacy = {
      id: 'legacy-workout', status: 'completed', endedAt: '2025-01-02T10:00:00Z',
      exercises: [{ id: 'legacy-entry', exerciseId: 'legacy-exercise', sets: [], note: '' }]
    };
    const oldExercise = { id: 'legacy-exercise', name: 'Elevação pélvica', muscleGroups: ['glutes'], movement: 'legs' };
    const editedExercise = { ...oldExercise, name: 'Bíceps', muscleGroups: ['biceps'], movement: 'pull' };
    const legacyDb = new DatabaseSync(dbPath);
    legacyDb.prepare('INSERT INTO "SyncRecords" ("UserId", "Kind", "EntityId", "Json", "UpdatedAt", "Deleted") VALUES (?, ?, ?, ?, ?, 0)')
      .run(alice.id, 'workout', legacy.id, JSON.stringify(legacy), '2025-01-02T10:00:00+00:00');
    legacyDb.close();
    const revision = { 'X-InfoGym-Exercise-Revision': '2' };
    assert.equal((await request(server.origin, '/api/sync/exercise/legacy-exercise', upgradedAlice.cookie, 'PUT',
      { entity: editedExercise, previous: oldExercise }, revision)).status, 204);
    let records = await (await request(server.origin, '/api/sync', upgradedAlice.cookie)).json();
    let saved = records.find(record => record.entityId === legacy.id).payload;
    assert.equal(saved.exercises[0].exerciseSnapshot.name, 'Elevação pélvica');
    assert.equal((await request(server.origin, '/api/sync/workout/legacy-workout', upgradedAlice.cookie, 'PUT', legacy)).status, 204);
    records = await (await request(server.origin, '/api/sync', upgradedAlice.cookie)).json();
    saved = records.find(record => record.entityId === legacy.id).payload;
    assert.equal(saved.exercises[0].exerciseSnapshot.name, 'Elevação pélvica');
    assert.equal((await request(server.origin, '/api/sync/exercise/legacy-exercise', upgradedAlice.cookie, 'PUT',
      { entity: { ...editedExercise, name: 'Outro' }, previous: oldExercise }, revision)).status, 409);
    assert.equal((await request(server.origin, '/api/sync/workout/unknown-workout', upgradedAlice.cookie, 'PUT', legacy)).status, 409);
    assert.equal((await request(server.origin, '/api/sync/exercise/legacy-exercise', upgradedAlice.cookie, 'PUT', oldExercise)).status, 409);
  } finally {
    if (server) await stop(server.process);
    await rm(directory, { recursive: true, force: true });
  }
});
