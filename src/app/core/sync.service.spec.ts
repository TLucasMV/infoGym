import { TestBed } from '@angular/core/testing';
import { getDatabase } from './database';
import { ExerciseCatalog, Workout } from './models';
import { SyncService } from './sync.service';
import { defaultCatalogId, WorkoutStore } from './workout-store.service';
import { CatalogShareService } from './catalog-share.service';

describe('SyncService concurrent edits', () => {
  const id = 'sync-race-test-workout';
  let store: WorkoutStore;
  let sync: SyncService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{
        provide: CatalogShareService,
        useValue: { publishChanges: async () => {}, refreshSubscriptions: async () => {} }
      }]
    });
    store = TestBed.inject(WorkoutStore);
    sync = TestBed.inject(SyncService);
    spyOn(store, 'migrateLegacyCatalog').and.resolveTo();
    sync.configured = true;
    sync.online.set(true);
    sync.userName.set('Test');
  });

  afterEach(async () => {
    const db = await getDatabase();
    await db.delete('workouts', id);
    await db.delete('syncQueue', `workout:${id}`);
    await db.delete('images', 'sync-race-test-image');
    await db.delete('syncQueue', 'image:sync-race-test-image');
    await db.delete('exercises', 'sync-race-test-exercise');
    await db.delete('syncQueue', 'exercise:sync-race-test-exercise');
    await db.delete('catalogs', 'sync-race-test-catalog');
    await db.delete('syncQueue', 'catalog:sync-race-test-catalog');
  });

  it('clears the connection error after account initialization is retried successfully', async () => {
    sync.userName.set(null);
    spyOn(sync, 'refreshQueueCount').and.resolveTo();
    const fetch = spyOn(window, 'fetch').and.returnValues(
      Promise.reject(new Error('Network unavailable')),
      Promise.resolve(Response.json({ googleEnabled: true })),
      Promise.resolve(new Response(null, { status: 401 }))
    );

    await sync.initialize();
    expect(sync.state()).toBe('error');
    expect(sync.error()).toContain('Network unavailable');
    await sync.initialize();
    expect(sync.state()).toBe('local');
    expect(sync.error()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('automatically retries transient sync errors with increasing delay', async () => {
    const callbacks: (() => void)[] = [];
    const delays: number[] = [];
    spyOn(window, 'setTimeout').and.callFake((handler, delay) => {
      if (typeof handler !== 'function') throw new Error('Expected a retry callback');
      callbacks.push(() => handler());
      delays.push(delay ?? 0);
      return callbacks.length;
    });
    const clear = spyOn(window, 'clearTimeout').and.stub();
    spyOn(TestBed.inject(CatalogShareService), 'refreshSubscriptions').and.rejectWith(new Error('Servidor indisponível'));

    await sync.syncNow();
    expect(sync.error()).toContain('Servidor indisponível');
    await sync.syncNow();
    expect(delays).toEqual([5000, 10000]);
    expect(clear).toHaveBeenCalledWith(1);
    const retry = spyOn(sync, 'syncNow').and.resolveTo();
    callbacks[1]();
    expect(retry).toHaveBeenCalled();
  });

  it('automatically retries account initialization after a connection error', async () => {
    let callback: (() => void) | undefined;
    spyOn(window, 'setTimeout').and.callFake((handler) => {
      if (typeof handler !== 'function') throw new Error('Expected a retry callback');
      callback = () => handler();
      return 1;
    });
    spyOn(window, 'clearTimeout').and.stub();
    spyOn(sync, 'refreshQueueCount').and.resolveTo();
    spyOn(window, 'fetch').and.rejectWith(new Error('Servidor indisponível'));
    await sync.initialize();
    expect(sync.state()).toBe('error');
    const initialize = spyOn(sync, 'initialize').and.resolveTo();
    expect(callback).toBeDefined();
    callback!();
    expect(initialize).toHaveBeenCalled();
  });

  it('downloads an exercise without a muscle classification', async () => {
    const exercise = {
      id: 'sync-race-test-exercise', name: 'Novo exercício',
      muscleGroups: [], movement: 'unclassified' as const
    };
    spyOn(window, 'fetch').and.callFake(async input => {
      if (String(input) === '/api/sync') return Response.json([
        { kind: 'exercise', entityId: exercise.id, deleted: false, updatedAt: 'revision-1', payload: exercise }
      ]);
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await sync.syncNow();
    expect(sync.state()).toBe('synced');
    expect(await (await getDatabase()).get('exercises', exercise.id)).toEqual(exercise);
  });

  it('publishes catalogs only after their pending changes are uploaded', async () => {
    const catalog: ExerciseCatalog = {
      id: 'sync-race-test-catalog', name: 'Novo', gymNames: [], exerciseIds: [], order: 0, createdAt: ''
    };
    const shares = TestBed.inject(CatalogShareService);
    const publish = spyOn(shares, 'publishChanges').and.callFake(async () => {
      expect(await (await getDatabase()).get('syncQueue', `catalog:${catalog.id}`)).toBeUndefined();
    });
    await store.saveCatalog(catalog);
    sync.online.set(false);
    await sync.syncNow();
    expect(publish).not.toHaveBeenCalled();
    expect(await (await getDatabase()).get('syncQueue', `catalog:${catalog.id}`)).toBeDefined();

    sync.online.set(true);
    spyOn(window, 'fetch').and.callFake(async (input, init) => {
      if (String(input) === `/api/sync/catalog/${catalog.id}` && init?.method === 'PUT') {
        return new Response(null, { status: 204 });
      }
      if (String(input) === '/api/sync') return Response.json([]);
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await sync.syncNow();
    expect(sync.state()).toBe('synced');
    expect(publish).toHaveBeenCalled();
  });

  it('sends migrated groups before exercises and stops if the account group was changed', async () => {
    const db = await getDatabase();
    const groupId = 'sync-essential-group-test';
    const exerciseId = 'sync-race-test-exercise';
    const group = { id: groupId, name: 'Bíceps', regions: ['Braquial'], createdAt: '2025-01-01' };
    const exercise = { id: exerciseId, name: 'Rosca', muscleGroups: ['biceps' as const], movement: 'pull' as const };
    const fetch = spyOn(window, 'fetch').and.callFake(async (input, init) => {
      if (String(input).endsWith(`/training-group/${groupId}`)) {
        expect((init?.headers as Record<string, string>)['X-InfoGym-Training-Group-Create']).toBe('1');
        return new Response(null, { status: 409 });
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    try {
      await db.put('trainingGroups', group);
      await db.put('exercises', exercise);
      await db.put('syncQueue', {
        id: `training-group:${groupId}`, type: 'training-group', entityId: groupId,
        createdAt: '', attempts: 0, essentialGroupCreate: true
      });
      await db.put('syncQueue', {
        id: `exercise:${exerciseId}`, type: 'exercise', entityId: exerciseId,
        createdAt: '', attempts: 0, previousExercise: exercise
      });
      await sync.syncNow();
      expect(sync.state()).toBe('error');
      expect(sync.error()).toContain('grupo do Frango Essencial');
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(await db.get('syncQueue', `exercise:${exerciseId}`)).toBeDefined();
    } finally {
      await db.delete('trainingGroups', groupId);
      await db.delete('syncQueue', `training-group:${groupId}`);
    }
  });

  it('uploads a second edit made while the first upload is in flight', async () => {
    const workout: Workout = {
      id, gymId: '', kind: 'strength', startedAt: '2025-01-01T00:00:00.000Z',
      status: 'active', exercises: [], note: 'first', imageIds: [], updatedAt: ''
    };
    const uploads: string[] = [];
    let release!: () => void;
    let notifyStarted!: () => void;
    const started = new Promise<void>(resolve => { notifyStarted = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    spyOn(window, 'fetch').and.callFake(async (input, init) => {
      if (init?.method === 'PUT') {
        uploads.push(JSON.parse(String(init.body)).note);
        if (uploads.length === 1) {
          notifyStarted();
          await blocked;
        }
        return new Response(null, { status: 204 });
      }
      if (String(input) === '/api/sync') return Response.json([]);
      throw new Error(`Unexpected request: ${String(input)}`);
    });

    await store.saveWorkout(workout);
    const running = sync.syncNow();
    await started;
    await store.saveWorkout({ ...workout, note: 'second' });
    release();
    await running;

    expect(uploads).toEqual(['first', 'second']);
    expect(await (await getDatabase()).get('syncQueue', `workout:${id}`)).toBeUndefined();
  });

  it('removes a pending workout if its catalog is unpublished during upload', async () => {
    const db = await getDatabase();
    const shares = TestBed.inject(CatalogShareService);
    let refreshes = 0;
    spyOn(shares, 'refreshSubscriptions').and.callFake(async () => {
      if (++refreshes === 2) {
        await db.delete('workouts', id);
        await db.delete('syncQueue', `workout:${id}`);
      }
    });
    spyOn(window, 'fetch').and.callFake(async (input, init) => {
      if (init?.method === 'PUT') return new Response(null, { status: 409 });
      if (String(input) === '/api/sync') return Response.json([]);
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    await store.saveWorkout({
      id, gymId: '', catalogId: 'followed-test', kind: 'strength', startedAt: '2025-01-01',
      status: 'active', exercises: [], note: '', imageIds: [], updatedAt: ''
    });
    await sync.syncNow();
    expect(await db.get('workouts', id)).toBeUndefined();
    expect(await db.get('syncQueue', `workout:${id}`)).toBeUndefined();
    expect(sync.state()).toBe('synced');
  });

  it('does not replace a new local image with a download already in flight', async () => {
    const imageId = 'sync-race-test-image';
    const metadata = {
      id: imageId, workoutId: id, name: 'image.png', mimeType: 'image/png',
      createdAt: '2025-01-01T00:00:00.000Z'
    };
    let release!: () => void;
    let notifyStarted!: () => void;
    const started = new Promise<void>(resolve => { notifyStarted = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    spyOn(window, 'fetch').and.callFake(async (input) => {
      if (String(input) === '/api/sync') {
        return Response.json([{
          kind: 'image', entityId: imageId, deleted: false, payload: metadata
        }]);
      }
      if (String(input) === `/api/images/${imageId}`) {
        notifyStarted();
        await blocked;
        return new Response(new Blob(['remote'], { type: 'image/png' }));
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });

    const running = sync.syncNow();
    await started;
    const db = await getDatabase();
    const tx = db.transaction(['images', 'syncQueue'], 'readwrite');
    await tx.objectStore('images').put({ ...metadata, blob: new Blob(['local'], { type: 'image/png' }) });
    await tx.objectStore('syncQueue').put({
      id: `image:${imageId}`, type: 'image', entityId: imageId,
      createdAt: metadata.createdAt, attempts: 0, changeId: crypto.randomUUID()
    });
    await tx.done;
    sync.online.set(false);
    release();
    await running;

    expect(await (await db.get('images', imageId))?.blob.text()).toBe('local');
    expect(await db.get('syncQueue', `image:${imageId}`)).toBeDefined();
  });

  it('uses the uploaded exercise as the revision for an edit made during upload', async () => {
    const db = await getDatabase();
    const exercise = { id: 'sync-race-test-exercise', name: 'Original', muscleGroups: ['chest' as const], movement: 'push' as const };
    await db.put('exercises', exercise);
    const uploads: { entity: typeof exercise; previous: typeof exercise }[] = [];
    let release!: () => void;
    let notifyStarted!: () => void;
    const started = new Promise<void>(resolve => { notifyStarted = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    spyOn(window, 'fetch').and.callFake(async (input, init) => {
      if (init?.method === 'PUT') {
        uploads.push(JSON.parse(String(init.body)));
        if (uploads.length === 1) {
          notifyStarted();
          await blocked;
        }
        return new Response(null, { status: 204 });
      }
      if (String(input) === '/api/sync') return Response.json([]);
      throw new Error(`Unexpected request: ${String(input)}`);
    });

    await store.saveExercise({ ...exercise, name: 'First' });
    const running = sync.syncNow();
    await started;
    await store.saveExercise({ ...exercise, name: 'Second' });
    release();
    await running;

    expect(uploads.map(item => [item.previous.name, item.entity.name]))
      .toEqual([['Original', 'First'], ['First', 'Second']]);
    expect(sync.state()).toBe('synced');
  });

    it('uses the uploaded catalog as the baseline for an edit made during upload', async () => {
      const db = await getDatabase();
      const catalog: ExerciseCatalog = {
        id: 'sync-race-test-catalog', name: 'Original', gymNames: [], exerciseIds: [], order: 0, createdAt: ''
      };
      await db.put('catalogs', catalog);
      const uploads: { entity: ExerciseCatalog; previous: ExerciseCatalog }[] = [];
      let release!: () => void;
      let notifyStarted!: () => void;
      const started = new Promise<void>(resolve => { notifyStarted = resolve; });
      const blocked = new Promise<void>(resolve => { release = resolve; });
      spyOn(window, 'fetch').and.callFake(async (input, init) => {
        if (init?.method === 'PUT') {
          uploads.push(JSON.parse(String(init.body)));
          if (uploads.length === 1) {
            notifyStarted();
            await blocked;
          }
          return new Response(null, { status: 204 });
        }
        if (String(input) === '/api/sync') return Response.json([]);
        throw new Error(`Unexpected request: ${String(input)}`);
      });
      await store.saveCatalog({ ...catalog, name: 'First' });
      const running = sync.syncNow();
      await started;
      await store.saveCatalog({ ...catalog, name: 'Second' });
      release();
      await running;
      expect(uploads.map(item => [item.previous.name, item.entity.name]))
        .toEqual([['Original', 'First'], ['First', 'Second']]);
      expect(sync.state()).toBe('synced');
    });

    it('preserves both catalog versions after a stale revision is rejected', async () => {
      const db = await getDatabase();
      const base: ExerciseCatalog = {
        id: 'sync-race-test-catalog', name: 'Original', gymNames: [], exerciseIds: [], order: 0, createdAt: ''
      };
      const local = { ...base, name: 'Local' };
      const remote = { ...base, name: 'Remote' };
      spyOn(window, 'fetch').and.callFake(async (input, init) => {
        if (init?.method === 'PUT') return new Response(null, { status: 409 });
        if (String(input) === '/api/sync') return Response.json([
          { kind: 'catalog', entityId: base.id, deleted: false, updatedAt: 'one', payload: remote }
        ]);
        throw new Error(`Unexpected request: ${String(input)}`);
      });
      let copyId = '';
      try {
        await db.put('catalogs', base);
        await store.saveCatalog(local);
        const retryTimer = spyOn(window, 'setTimeout').and.callThrough();
        await sync.syncNow();
        expect(sync.catalogConflictId()).toBe(base.id);
        expect(retryTimer).not.toHaveBeenCalled();
        await sync.reviewCatalogConflict();
        await sync.keepBothCatalogVersions();
        const copy = (await db.getAll('catalogs')).find(item => item.name === 'Local - cópia deste aparelho')!;
        copyId = copy.id;
        expect(await db.get('catalogs', base.id)).toEqual(remote);
        expect(copy.id).not.toBe(base.id);
        expect((await db.get('syncQueue', `catalog:${copy.id}`))?.previousCatalog).toBeNull();
        expect(await db.get('syncQueue', `catalog:${base.id}`)).toBeUndefined();
      } finally {
        if (copyId) {
          await db.delete('catalogs', copyId);
          await db.delete('syncQueue', `catalog:${copyId}`);
        }
      }
    });

  it('does not upload a migrated catalog over an existing remote catalog', async () => {
    const db = await getDatabase();
    const queueId = `catalog:${defaultCatalogId}`;
    const savedQueue = await db.get('syncQueue', queueId);
    const catalog = {
      id: defaultCatalogId, name: 'Local', gymNames: [], exerciseIds: [],
      order: 0, createdAt: '2025-01-01'
    };
    spyOn(store, 'legacyCatalogBeforeSync').and.resolveTo(catalog);
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(Response.json([
      { kind: 'catalog', entityId: defaultCatalogId, deleted: false, payload: { ...catalog, name: 'Remote' } }
    ]));
    try {
      await db.put('syncQueue', {
        id: queueId, type: 'catalog', entityId: defaultCatalogId,
        createdAt: catalog.createdAt, attempts: 0, changeId: 'legacy-test'
      });
      await sync.syncNow();
      expect(sync.state()).toBe('error');
      expect(sync.error()).toContain('outro aparelho');
      expect(fetchSpy.calls.allArgs().some(([input, init]) =>
        String(input).includes(`/api/sync/catalog/${defaultCatalogId}`) && init?.method === 'PUT')).toBeFalse();
      expect(await db.get('syncQueue', queueId)).toBeDefined();
    } finally {
      if (savedQueue) await db.put('syncQueue', savedQueue); else await db.delete('syncQueue', queueId);
    }
  });

  it('preserves both versions of an old pending exercise and its workout history', async () => {
    const db = await getDatabase();
    const exerciseId = 'sync-race-test-exercise';
    const catalogId = 'sync-conflict-test-catalog';
    const local = { id: exerciseId, name: 'Local', muscleGroups: ['chest' as const], movement: 'push' as const };
    const remote = { ...local, name: 'Remote' };
    const workout: Workout = {
      id, gymId: '', kind: 'strength', startedAt: '2025-01-01', status: 'completed',
      exercises: [{ id: 'entry', exerciseId, sets: [], note: '' }], note: '', imageIds: [], updatedAt: ''
    };
    spyOn(window, 'fetch').and.callFake(async () => Response.json([
      { kind: 'exercise', entityId: exerciseId, deleted: false, updatedAt: 'revision-1', payload: remote }
    ]));
    let copyId = '';
    try {
      await db.put('exercises', local);
      await db.put('workouts', workout);
      await db.put('catalogs', {
        id: catalogId, name: 'Catalog', gymNames: [], exerciseIds: [exerciseId],
        optionalExerciseIds: [exerciseId], order: 0, createdAt: ''
      });
      await db.put('syncQueue', {
        id: `exercise:${exerciseId}`, type: 'exercise', entityId: exerciseId, createdAt: '', attempts: 0
      });
      await sync.syncNow();
      expect(sync.exerciseConflictId()).toBe(exerciseId);
      await sync.reviewExerciseConflict();
      expect(sync.exerciseConflictReview()?.remote?.name).toBe('Remote');
      await sync.keepBothExerciseVersions();
      const catalog = (await db.get('catalogs', catalogId))!;
      copyId = catalog.exerciseIds[1];
      expect(catalog.exerciseIds[0]).toBe(exerciseId);
      expect(catalog.optionalExerciseIds).toEqual([exerciseId, copyId]);
      expect((await db.get('exercises', exerciseId))?.name).toBe('Remote');
      expect((await db.get('exercises', copyId))?.name).toBe('Local');
      expect((await db.get('workouts', id))?.exercises[0].exerciseSnapshot?.name).toBe('Local');
      expect((await db.get('syncQueue', `exercise:${copyId}`))?.previousExercise).toBeNull();
      expect((await db.get('syncQueue', `catalog:${catalogId}`))?.previousCatalog?.exerciseIds)
        .toEqual([exerciseId]);
      expect(await db.get('syncQueue', `exercise:${exerciseId}`)).toBeUndefined();
    } finally {
      await db.delete('catalogs', catalogId);
      await db.delete('syncQueue', `catalog:${catalogId}`);
      if (copyId) {
        await db.delete('exercises', copyId);
        await db.delete('syncQueue', `exercise:${copyId}`);
      }
    }
  });

  it('requires a new review if the account version changes while resolving a conflict', async () => {
    const db = await getDatabase();
    const exerciseId = 'sync-race-test-exercise';
    const local = { id: exerciseId, name: 'Local', muscleGroups: ['chest' as const], movement: 'push' as const };
    let revision = 'one';
    spyOn(window, 'fetch').and.callFake(async () => Response.json([
      { kind: 'exercise', entityId: exerciseId, deleted: false, updatedAt: revision, payload: local }
    ]));
    await db.put('exercises', local);
    await db.put('syncQueue', {
      id: `exercise:${exerciseId}`, type: 'exercise', entityId: exerciseId, createdAt: '', attempts: 0
    });
    await sync.syncNow();
    await sync.reviewExerciseConflict();
    revision = 'two';
    await expectAsync(sync.keepBothExerciseVersions()).toBeRejectedWithError(/mudou novamente/);
    expect(await db.get('syncQueue', `exercise:${exerciseId}`)).toBeDefined();
    expect(await db.get('exercises', exerciseId)).toEqual(local);
  });

  it('keeps the account catalog and an independent copy of the migrated local catalog', async () => {
    const db = await getDatabase();
    const queueId = `catalog:${defaultCatalogId}`;
    const savedCatalog = await db.get('catalogs', defaultCatalogId);
    const savedMarker = await db.get('metadata', 'legacy-catalog-migration');
    const savedQueue = await db.get('syncQueue', queueId);
    const exercise = { id: 'sync-race-test-exercise', name: 'Local', muscleGroups: ['chest' as const], movement: 'push' as const };
    const local = {
      id: defaultCatalogId, name: 'Local', gymNames: ['Local Gym'],
      exerciseIds: [exercise.id], order: 0, createdAt: '2025-01-01'
    };
    const remote = { ...local, name: 'Account', gymNames: ['Account Gym'], exerciseIds: [] };
    spyOn(window, 'fetch').and.callFake(async () => Response.json([
      { kind: 'catalog', entityId: defaultCatalogId, deleted: false, updatedAt: 'revision-1', payload: remote }
    ]));
    let copyId = '';
    let copyExercise = '';
    try {
      await db.put('exercises', exercise);
      await db.put('catalogs', local);
      await db.put('metadata', { key: 'legacy-catalog-migration', pending: true });
      await db.put('syncQueue', {
        id: queueId, type: 'catalog', entityId: defaultCatalogId, createdAt: '', attempts: 0
      });
      await sync.syncNow();
      expect(sync.catalogConflict()).toBeTrue();
      await sync.reviewCatalogConflict();
      await sync.keepBothCatalogVersions();
      const copy = (await db.getAll('catalogs')).find(item => item.name === 'Local - cópia deste aparelho')!;
      copyId = copy.id;
      copyExercise = copy.exerciseIds[0];
      expect(await db.get('catalogs', defaultCatalogId)).toEqual(remote);
      expect(copyExercise).not.toBe(exercise.id);
      expect((await db.get('exercises', copyExercise))?.name).toBe('Local');
      expect(await db.get('metadata', 'legacy-catalog-migration')).toBeUndefined();
      expect(await db.get('syncQueue', queueId)).toBeUndefined();
    } finally {
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', defaultCatalogId);
      if (savedMarker) await db.put('metadata', savedMarker); else await db.delete('metadata', 'legacy-catalog-migration');
      if (savedQueue) await db.put('syncQueue', savedQueue); else await db.delete('syncQueue', queueId);
      if (copyId) {
        await db.delete('catalogs', copyId);
        await db.delete('syncQueue', `catalog:${copyId}`);
      }
      if (copyExercise) {
        await db.delete('exercises', copyExercise);
        await db.delete('syncQueue', `exercise:${copyExercise}`);
      }
    }
  });
});
