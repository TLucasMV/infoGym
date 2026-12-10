import { TestBed } from '@angular/core/testing';
import { CatalogShareService, SharedCatalog } from './catalog-share.service';
import { getDatabase } from './database';
import { Workout } from './models';
import { WorkoutStore } from './workout-store.service';

describe('shared catalogs', () => {
  const shareId = 'c0c163a4-72cb-476b-adcc-545fcac7ed6d';
  const workoutId = 'shared-catalog-test-workout';
  const otherWorkoutId = 'shared-catalog-unrelated-workout';
  let shares: CatalogShareService;
  let store: WorkoutStore;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    shares = TestBed.inject(CatalogShareService);
    store = TestBed.inject(WorkoutStore);
  });

  afterEach(async () => {
    const db = await getDatabase();
    const catalogId = `followed-${shareId}`;
    const catalog = await db.get('catalogs', catalogId);
    if (catalog) {
      for (const id of catalog.exerciseIds) {
        const exercise = await db.get('exercises', id);
        for (const groupId of exercise?.trainingGroupIds ?? []) {
          await db.delete('trainingGroups', groupId);
          await db.delete('syncQueue', `training-group:${groupId}`);
        }
        await db.delete('exercises', id);
        await db.delete('syncQueue', `exercise:${id}`);
      }
    }
    await db.delete('catalogs', catalogId);
    await db.delete('syncQueue', `catalog:${catalogId}`);
    await db.delete('workouts', workoutId);
    await db.delete('syncQueue', `workout:${workoutId}`);
    await db.delete('workouts', otherWorkoutId);
    await db.delete('syncQueue', `workout:${otherWorkoutId}`);
  });

  it('updates followed catalogs and removes their workouts and pending changes after unpublish', async () => {
    const share: SharedCatalog = {
      id: shareId, ownerId: 7, ownerName: 'Ana', active: true,
      content: {
        catalog: { id: 'original', name: 'Treino', gymNames: ['Academia'], exerciseIds: ['exercise'], optionalExerciseIds: ['exercise'] },
        groups: [{ id: 'group', name: 'Peito', regions: ['Superior'], createdAt: '2025-01-01' }],
        exercises: [{
          id: 'exercise', name: 'Supino', trainingGroupIds: ['group'], targetRegions: ['Superior'],
          muscleGroups: ['chest'], movement: 'push'
        }]
      }
    };
    spyOn(window, 'fetch').and.callFake(async (input, init) => {
      const path = String(input);
      if (path === `/api/catalog-shares/${shareId}/follow` && init?.method === 'POST') {
        return new Response(null, { status: 204 });
      }
      if (path === '/api/catalog-shares/subscriptions') {
        return Response.json([share.active ? share : { ...share, content: null }]);
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    await shares.follow(shareId);
    const db = await getDatabase();
    const catalog = (await db.get('catalogs', `followed-${shareId}`))!;
    const exercise = (await db.get('exercises', catalog.exerciseIds[0]))!;
    expect(catalog.followedShareId).toBe(shareId);
    expect(catalog.optionalExerciseIds).toEqual([exercise.id]);
    await expectAsync(store.saveCatalog({ ...catalog, optionalExerciseIds: [] })).toBeRejected();
    expect(await db.get('syncQueue', `exercise:${exercise.id}`)).toBeUndefined();
    expect(await db.get('syncQueue', `catalog:${catalog.id}`)).toBeUndefined();
    await expectAsync(store.saveExercise({ ...exercise, name: 'Tentativa' })).toBeRejected();
    await expectAsync(store.duplicateCatalog(catalog, 'Cópia', [])).toBeRejected();

    const workout: Workout = {
      id: workoutId, gymId: '', catalogId: catalog.id, kind: 'strength', status: 'completed',
      startedAt: '2025-01-01', endedAt: '2025-01-01', updatedAt: '2025-01-01',
      exercises: [{ id: 'entry', exerciseId: exercise.id, sets: [], note: '' }], note: '', imageIds: []
    };
    await db.put('workouts', workout);
    await db.put('workouts', { ...workout, id: otherWorkoutId, catalogId: 'other' });
    share.content.exercises[0].name = 'Supino atualizado';
    share.content.catalog.optionalExerciseIds = [];
    await shares.refreshSubscriptions();
    expect((await db.get('catalogs', catalog.id))?.optionalExerciseIds).toBeUndefined();
    expect((await db.get('exercises', exercise.id))?.name).toBe('Supino atualizado');
    expect((await db.get('workouts', workoutId))?.exercises[0].exerciseSnapshot?.name).toBe('Supino');
    const revision = store.revision();
    await shares.refreshSubscriptions();
    expect(store.revision()).toBe(revision);

    share.active = false;
    await shares.refreshSubscriptions();
    expect(await db.get('catalogs', catalog.id)).toBeUndefined();
    expect(await db.get('exercises', exercise.id)).toBeUndefined();
    expect(await db.get('workouts', workoutId)).toBeUndefined();
    expect(await db.get('workouts', otherWorkoutId)).toBeDefined();
    expect(await db.get('syncQueue', `workout:${workoutId}`)).toBeUndefined();
    await shares.refreshSubscriptions();
    expect(await db.get('workouts', workoutId)).toBeUndefined();
  });
});
