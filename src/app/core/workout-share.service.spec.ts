import { TestBed } from '@angular/core/testing';
import { getDatabase } from './database';
import { Workout } from './models';
import { SharedWorkoutContent, WorkoutShareService } from './workout-share.service';
import { WorkoutStore } from './workout-store.service';

describe('WorkoutShareService', () => {
  let shares: WorkoutShareService;
  let store: WorkoutStore;
  const content: SharedWorkoutContent = {
    kind: 'strength', catalogName: 'Compartilhado', startedAt: '2025-01-01T09:30:00Z', endedAt: '2025-01-01T10:00:00Z',
    groups: [{ id: 'foreign-group', name: 'Grupo compartilhado único', regions: ['Região única'] }],
    trainingGroupIds: ['foreign-group'],
    exercises: [{
      exercise: {
        id: 'foreign-exercise', name: 'Exercício compartilhado único', trainingGroupIds: ['foreign-group'],
        targetRegions: ['Região única'], muscleGroups: ['chest'], movement: 'push',
        equipment: null, equipmentCategory: null
      },
      seriesCount: 4, maxWeight: 25
    }],
    cardio: null
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    shares = TestBed.inject(WorkoutShareService);
    store = TestBed.inject(WorkoutStore);
  });

  it('publishes only the chosen workout details, without notes, photos or exercise images', async () => {
    const exercise = { ...content.exercises[0].exercise, equipment: undefined, equipmentCategory: undefined,
      imageDataUrl: 'data:image/gif;base64,private' };
    store.trainingGroups.set([{ ...content.groups[0], createdAt: '' }]);
    store.exercises.set([exercise]);
    const workout: Workout = {
      id: 'original', gymId: '', kind: 'strength', trainingGroupIds: ['foreign-group'],
      status: 'completed', startedAt: content.startedAt!, endedAt: content.endedAt, updatedAt: content.endedAt,
      note: 'private session note', imageIds: ['private photo'],
      exercises: [{
        id: 'entry', exerciseId: exercise.id, exerciseSnapshot: exercise,
        seriesCount: 4, maxWeight: 25, sets: [], note: 'private exercise note'
      }]
    };
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(Response.json({ id: 'share-id' }));
    expect(await shares.publish(workout)).toBe('share-id');
    const options = fetchSpy.calls.mostRecent().args[1]!;
    const body = JSON.parse(options.body as string) as SharedWorkoutContent;
    expect(body.startedAt).toBe(workout.startedAt);
    expect(body.exercises[0].seriesCount).toBe(4);
    expect(body.exercises[0].maxWeight).toBe(25);
    expect(JSON.stringify(body)).not.toContain('private');
    expect(body.groups[0].name).toBe('Grupo compartilhado único');
  });

  it('creates a separate active workout with queued, remapped exercises and no notes or photos', async () => {
    const db = await getDatabase();
    let copy: Workout | undefined;
    let legacyCopy: Workout | undefined;
    try {
      await shares.startCopy(content);
      copy = store.activeWorkout();
      expect(copy).toBeDefined();
      expect(copy!.id).not.toBe('original');
      expect(copy!.catalogId).toBeUndefined();
      expect(copy!.startedAt).toBe(content.startedAt!);
      expect(copy!.exercises[0].seriesCount).toBe(4);
      expect(copy!.exercises[0].maxWeight).toBe(25);
      expect(copy!.exercises[0].exerciseId).not.toBe('foreign-exercise');
      expect(copy!.exercises[0].exerciseSnapshot?.trainingGroupIds).toEqual(copy!.trainingGroupIds!);
      expect(copy!.note).toBe('');
      expect(copy!.exercises[0].note).toBe('');
      expect(copy!.imageIds).toEqual([]);
      expect(await db.get('syncQueue', `workout:${copy!.id}`)).toBeDefined();
      expect(await db.get('syncQueue', `exercise:${copy!.exercises[0].exerciseId}`)).toBeDefined();
      expect(await db.get('syncQueue', `training-group:${copy!.trainingGroupIds![0]}`)).toBeDefined();
      await expectAsync(shares.startCopy(content)).toBeRejectedWithError(/treino ativo/);
      expect((await db.getAll('workouts')).filter(item => item.status === 'active').length).toBe(1);
      await db.delete('workouts', copy!.id);
      await shares.startCopy({ ...content, startedAt: undefined });
      legacyCopy = store.activeWorkout();
      expect(legacyCopy?.startedAt).toBe(content.endedAt);
    } finally {
      if (copy) {
        const exerciseId = copy.exercises[0].exerciseId;
        const groupId = copy.trainingGroupIds![0];
        await db.delete('workouts', copy.id);
        await db.delete('exercises', exerciseId);
        await db.delete('trainingGroups', groupId);
        await db.delete('syncQueue', `workout:${copy.id}`);
        await db.delete('syncQueue', `exercise:${exerciseId}`);
        await db.delete('syncQueue', `training-group:${groupId}`);
      }
      if (legacyCopy) {
        await db.delete('workouts', legacyCopy.id);
        await db.delete('syncQueue', `workout:${legacyCopy.id}`);
      }
    }
  });

  it('rejects invalid group references before saving anything', async () => {
    const db = await getDatabase();
    const before = (await db.getAll('workouts')).length;
    await expectAsync(shares.startCopy({ ...content, trainingGroupIds: ['missing'] }))
      .toBeRejectedWithError(/grupo inválido/);
    expect((await db.getAll('workouts')).length).toBe(before);
  });

  it('rejects an invalid shared start date before saving anything', async () => {
    await expectAsync(shares.startCopy({ ...content, startedAt: 'invalid' }))
      .toBeRejectedWithError(/data inválida/);
  });
});
