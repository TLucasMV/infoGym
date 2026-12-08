import { defaultCatalogId, WorkoutStore } from './workout-store.service';
import { Exercise, isExerciseRecorded, TrainingGroup, Workout } from './models';
import { getDatabase } from './database';

describe('WorkoutStore recommendations', () => {
  const biceps: TrainingGroup = {
    id: 'test-biceps',
    name: 'Bíceps',
    regions: ['Cabeça longa', 'Cabeça curta', 'Braquial'],
    createdAt: '2025-01-01T00:00:00.000Z'
  };
  const triceps: TrainingGroup = {
    id: 'test-triceps',
    name: 'Tríceps',
    regions: ['Cabeça longa', 'Cabeça lateral', 'Cabeça medial'],
    createdAt: '2025-01-01T00:00:00.000Z'
  };
  const inclineCurl: Exercise = {
    id: 'incline-curl',
    name: 'Rosca inclinada',
    trainingGroupIds: ['test-biceps'],
    targetRegions: ['Cabeça longa'],
    muscleGroups: ['biceps'],
    movement: 'pull'
  };

  function completedWorkout(startedAt: string, groupId: string): Workout {
    return {
      id: `workout-${startedAt}`,
      gymId: 'gym',
      kind: 'strength',
      trainingGroupIds: [groupId],
      startedAt,
      endedAt: startedAt,
      status: 'completed',
      exercises: [
        {
          id: 'entry',
          exerciseId: 'incline-curl',
          sets: [{ id: 'set', weight: 10, reps: 10, completed: true }],
          note: ''
        }
      ],
      note: '',
      imageIds: [],
      updatedAt: startedAt
    };
  }

  let store: WorkoutStore;

  beforeEach(() => {
    store = new WorkoutStore();
    store.trainingGroups.set([biceps, triceps]);
    store.exercises.set([inclineCurl]);
    store.workouts.set([]);
  });

  it('shows only the previous-week report on Monday', () => {
    store.workouts.set([completedWorkout('2025-01-07T12:00:00.000Z', biceps.id)]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-13T12:00:00.000Z')
    );

    expect(recommendation.isMonday).toBeTrue();
    expect(recommendation.group).toBeUndefined();
    expect(recommendation.missingRegions).toEqual(['Tríceps']);
  });

  it('recommends short head and brachialis after a long-head workout', () => {
    store.workouts.set([completedWorkout('2025-01-10T12:00:00.000Z', biceps.id)]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-10T18:00:00.000Z')
    );

    expect(recommendation.group?.id).toBe(biceps.id);
    expect(recommendation.missingRegions).toEqual(['Cabeça curta', 'Braquial']);
  });

  it('recommends after all selected groups and finds missing regions per group', () => {
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    workout.trainingGroupIds = [triceps.id, biceps.id];
    store.workouts.set([workout]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-10T18:00:00.000Z')
    );

    expect(recommendation.group?.id).toBe(biceps.id);
    expect(recommendation.missingRegions).toContain('Braquial');
  });

  it('does not count cardio as a strength-group workout', () => {
    const cardio = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    cardio.kind = 'cardio';
    cardio.trainingGroupIds = [];
    store.workouts.set([cardio]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-10T18:00:00.000Z')
    );

    expect(recommendation.reason).toBe('Esse grupo ainda não foi priorizado nesta semana');
    expect(recommendation.missingRegions).toEqual(biceps.regions);
  });

  it('requires an integer set count and an explicitly entered non-negative weight', () => {
    const entry = {
      id: 'entry', exerciseId: inclineCurl.id, sets: [], note: '',
      seriesCount: 3, maxWeight: null
    };
    expect(isExerciseRecorded(entry)).toBeFalse();
    expect(isExerciseRecorded({ ...entry, maxWeight: 0 })).toBeTrue();
    expect(isExerciseRecorded({ ...entry, seriesCount: 1.5, maxWeight: 10 })).toBeFalse();
    expect(isExerciseRecorded({ ...entry, maxWeight: -1 })).toBeFalse();
  });

  it('hides the old automatic gym without removing it from workout history', () => {
    store.gyms.set([
      { id: 'my-gym', name: 'Minha academia', createdAt: '2025-01-01' },
      { id: 'named', name: 'Academia Central', createdAt: '2025-01-01' }
    ]);
    expect(store.selectableGyms().map(gym => gym.id)).toEqual(['named']);
    expect(store.gymName('my-gym')).toBe('Minha academia');

    store.gyms.set([{ id: 'my-gym', name: 'Academia renomeada', createdAt: '2025-01-01' }]);
    expect(store.selectableGyms().map(gym => gym.id)).toEqual(['my-gym']);
  });

  it('rejects a gym name containing only whitespace', async () => {
    await expectAsync(store.addGym('   ')).toBeRejectedWithError('Informe o nome da academia.');
  });

  it('finds missing regions independently for multiple selected groups', () => {
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    workout.trainingGroupIds = [biceps.id, triceps.id];
    expect(store.missingWorkoutRegions(workout)).toEqual([
      { group: biceps, regions: ['Cabeça curta', 'Braquial'] },
      { group: triceps, regions: triceps.regions }
    ]);
  });

  it('does not count incomplete exercises and recommends a missing region', () => {
    const shortCurl: Exercise = { ...inclineCurl, id: 'short-curl', targetRegions: ['Cabeça curta'] };
    store.exercises.set([inclineCurl, shortCurl]);
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    workout.exercises[0] = {
      ...workout.exercises[0], sets: [], seriesCount: 3, maxWeight: null
    };
    expect(store.missingWorkoutRegions(workout)[0].regions).toEqual(biceps.regions);
    workout.exercises[0].maxWeight = 0;
    expect(store.nextWorkoutExercise(workout)).toEqual({
      exercise: shortCurl,
      group: biceps,
      regions: ['Cabeça curta', 'Braquial'],
      nextGroup: false
    });

  });

  it('preserves an exercise and its trained regions when its catalog entry changes', () => {
    const empty = { ...completedWorkout('2025-01-10T12:00:00.000Z', biceps.id), exercises: [] };
    const workout = store.addWorkoutExercise(empty, inclineCurl.id);
    workout.exercises[0].seriesCount = 3;
    workout.exercises[0].maxWeight = 10;

    store.exercises.set([{
      ...inclineCurl, name: 'Outro exercício', targetRegions: ['Cabeça curta'], muscleGroups: ['chest']
    }]);

    const entry = workout.exercises[0];
    expect(store.workoutExerciseName(entry)).toBe('Rosca inclinada');
    expect(store.workoutExercise(entry)?.muscleGroups).toEqual(['biceps']);
    expect(store.missingWorkoutRegions(workout)[0].regions).toEqual(['Cabeça curta', 'Braquial']);
  });

  it('uses the original exercise record for workouts saved before snapshots existed', () => {
    const entry = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id).exercises[0];
    expect(store.workoutExerciseName(entry)).toBe('Rosca inclinada');
  });

  it('snapshots legacy workout exercises before a group region is renamed', async () => {
    const db = await getDatabase();
    const group = { ...biceps, id: 'snapshot-test-group' };
    const exercise = { ...inclineCurl, id: 'snapshot-test-exercise', trainingGroupIds: [group.id] };
    const workout = {
      ...completedWorkout('2025-01-10T12:00:00.000Z', group.id),
      id: 'snapshot-test-workout',
      exercises: [{ id: 'snapshot-test-entry', exerciseId: exercise.id, sets: [], note: '' }]
    };
    try {
      await db.put('trainingGroups', group);
      await db.put('exercises', exercise);
      await db.put('workouts', workout);
      await store.saveTrainingGroup({ ...group, regions: ['Novo nome', ...group.regions.slice(1)] });

      expect((await db.get('exercises', exercise.id))?.targetRegions).toEqual(['Novo nome']);
      expect((await db.get('workouts', workout.id))?.exercises[0].exerciseSnapshot?.targetRegions)
        .toEqual(['Cabeça longa']);
      expect(await db.get('syncQueue', `workout:${workout.id}`)).toBeDefined();
    } finally {
      await db.delete('trainingGroups', group.id);
      await db.delete('exercises', exercise.id);
      await db.delete('workouts', workout.id);
      await db.delete('syncQueue', `training-group:${group.id}`);
      await db.delete('syncQueue', `exercise:${exercise.id}`);
      await db.delete('syncQueue', `workout:${workout.id}`);
    }
  });

  it('records group names when a workout is completed', async () => {
    const workout = { ...completedWorkout('2025-01-10T12:00:00.000Z', biceps.id), id: 'group-name-test' };
    const db = await getDatabase();
    try {
      await store.finishWorkout(workout);
      expect((await db.get('workouts', workout.id))?.trainingGroupNames).toEqual([biceps.name]);
    } finally {
      await db.delete('workouts', workout.id);
      await db.delete('syncQueue', `workout:${workout.id}`);
    }
  });

  it('merges a migrated local catalog with a catalog already synchronized on another device', async () => {
    const db = await getDatabase();
    const saved = await db.get('catalogs', defaultCatalogId);
    const savedQueue = await db.get('syncQueue', `catalog:${defaultCatalogId}`);
    const savedMarker = await db.get('metadata', 'legacy-catalog-migration');
    const local = {
      id: defaultCatalogId, name: 'Local', gymNames: ['Local Gym'],
      exerciseIds: ['local-exercise'], order: 0, createdAt: '2025-01-01'
    };
    try {
      await db.put('metadata', { key: 'legacy-catalog-migration', pending: true });
      await db.put('catalogs', local);
      const previous = await store.legacyCatalogBeforeSync();
      await db.put('catalogs', { ...local, name: 'Remote', gymNames: ['Remote Gym'], exerciseIds: ['remote-exercise'] });
      expect(await store.legacyCatalogBeforeSync()).toEqual(local);
      await store.migrateLegacyCatalog(previous, true);
      const merged = (await db.get('catalogs', defaultCatalogId))!;
      expect(merged.name).toBe('Remote');
      expect(merged.exerciseIds).toEqual(['remote-exercise', 'local-exercise']);
      expect(merged.gymNames).toEqual(['Remote Gym', 'Local Gym']);
      expect(await db.get('metadata', 'legacy-catalog-migration')).toBeUndefined();
      expect(await db.get('syncQueue', `catalog:${defaultCatalogId}`)).toBeDefined();
    } finally {
      if (saved) await db.put('catalogs', saved); else await db.delete('catalogs', defaultCatalogId);
      if (savedQueue) await db.put('syncQueue', savedQueue); else await db.delete('syncQueue', `catalog:${defaultCatalogId}`);
      if (savedMarker) await db.put('metadata', savedMarker); else await db.delete('metadata', 'legacy-catalog-migration');
    }
  });

  it('merges selected exercises from editable and followed catalogs as independent copies', async () => {
    const db = await getDatabase();
    const group = { ...biceps, id: 'merge-test-group', followedShareId: 'share' };
    const original = { ...inclineCurl, id: 'merge-test-exercise', trainingGroupIds: [group.id],
      followedShareId: 'share', imageDataUrl: 'data:image/png;base64,test' };
    const ignored = { ...inclineCurl, id: 'merge-test-ignored', trainingGroupIds: [group.id] };
    const first = { id: 'merge-test-first', name: 'Local', gymNames: ['A'], exerciseIds: [original.id, ignored.id],
      order: 0, createdAt: '2025-01-01' };
    const second = { id: 'merge-test-second', name: 'Seguido', gymNames: ['B'], exerciseIds: [original.id],
      order: 1, createdAt: '2025-01-01', followedShareId: 'share' };
    let resultId = '';
    let copiedIds: string[] = [];
    let groupIds: string[] = [];
    try {
      await db.put('trainingGroups', group);
      await db.put('exercises', original);
      await db.put('exercises', ignored);
      await db.put('catalogs', first);
      await db.put('catalogs', second);
      await store.refresh();
      const merged = await store.mergeCatalogs([
        { catalogId: first.id, exerciseIds: [original.id] },
        { catalogId: second.id, exerciseIds: [original.id] }
      ], 'Unidos', ['A', 'B']);
      resultId = merged.id;
      copiedIds = merged.exerciseIds;
      expect(copiedIds.length).toBe(2);
      expect(copiedIds[0]).not.toBe(copiedIds[1]);
      expect(merged.gymNames).toEqual(['A', 'B']);
      expect(merged.followedShareId).toBeUndefined();
      const copies = await Promise.all(copiedIds.map(id => db.get('exercises', id)));
      expect(copies.every(item => item?.name === original.name && item?.imageDataUrl === original.imageDataUrl &&
        !item.followedShareId)).toBeTrue();
      groupIds = [...new Set(copies.flatMap(item => item?.trainingGroupIds ?? []))];
      expect(groupIds.length).toBe(1);
      expect(groupIds[0]).not.toBe(group.id);
      expect((await db.get('trainingGroups', groupIds[0]))?.followedShareId).toBeUndefined();
      expect((await db.get('syncQueue', `catalog:${resultId}`))?.previousCatalog).toBeNull();
      expect(await db.get('catalogs', first.id)).toEqual(first);
      expect(await db.get('catalogs', second.id)).toEqual(second);
      expect(await db.get('exercises', original.id)).toEqual(original);
      await expectAsync(store.mergeCatalogs([
        { catalogId: first.id, exerciseIds: [] }, { catalogId: second.id, exerciseIds: [] }
      ], 'Vazio', [])).toBeRejectedWithError('Selecione pelo menos um exercício.');
      await expectAsync(store.mergeCatalogs([
        { catalogId: first.id, exerciseIds: ['missing'] }, { catalogId: second.id, exerciseIds: [] }
      ], 'Inválido', [])).toBeRejectedWithError(/mudaram/);
    } finally {
      for (const id of copiedIds) {
        await db.delete('exercises', id);
        await db.delete('syncQueue', `exercise:${id}`);
      }
      for (const id of groupIds) {
        await db.delete('trainingGroups', id);
        await db.delete('syncQueue', `training-group:${id}`);
      }
      if (resultId) {
        await db.delete('catalogs', resultId);
        await db.delete('syncQueue', `catalog:${resultId}`);
      }
      await db.delete('catalogs', first.id);
      await db.delete('catalogs', second.id);
      await db.delete('exercises', original.id);
      await db.delete('exercises', ignored.id);
      await db.delete('trainingGroups', group.id);
    }
  });

  it('suggests another group only after the selected group is covered', () => {
    const allBiceps: Exercise = { ...inclineCurl, targetRegions: biceps.regions };
    const tricepsExercise: Exercise = {
      ...inclineCurl, id: 'triceps-exercise', trainingGroupIds: [triceps.id],
      targetRegions: ['Cabeça lateral']
    };
    store.exercises.set([allBiceps, tricepsExercise]);
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    expect(store.nextWorkoutExercise(workout)).toEqual({
      exercise: tricepsExercise,
      group: triceps,
      regions: triceps.regions,
      nextGroup: true
    });
  });

  it('does not recommend a different group when missing regions have no available exercise', () => {
    const tricepsExercise: Exercise = {
      ...inclineCurl, id: 'triceps-exercise', trainingGroupIds: [triceps.id],
      targetRegions: ['Cabeça lateral']
    };
    store.exercises.set([inclineCurl, tricepsExercise]);
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    expect(store.nextWorkoutExercise(workout)).toEqual({
      group: biceps,
      regions: ['Cabeça curta', 'Braquial'],
      nextGroup: false
    });
  });
});
