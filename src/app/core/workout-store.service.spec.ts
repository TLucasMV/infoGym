import { defaultCatalogId, essencialCatalogId, WorkoutStore } from './workout-store.service';
import { Exercise, isExerciseRecorded, TrainingGroup, Workout } from './models';
import { getDatabase } from './database';
import { essencialExercises, essencialGroups, essencialV2Exercises } from './frango-essencial';

describe('WorkoutStore catalog import', () => {
  it('saves only selected imported group regions and queues the group for sync', async () => {
    const store = new WorkoutStore();
    const db = await getDatabase();
    const group: TrainingGroup = {
      id: `test-import-${crypto.randomUUID()}`, name: 'Novo grupo',
      regions: ['Região A', 'Região B'], createdAt: '2025-01-01', custom: true
    };
    const catalog = await store.importCatalog('Teste', [], [{
      name: 'Exercício novo', trainingGroupIds: [group.id], targetRegions: ['Região A'],
      muscleGroups: [], movement: 'unclassified', importGroup: group
    }]);
    try {
      expect((await db.get('trainingGroups', group.id))?.regions).toEqual(['Região A']);
      expect((await db.get('syncQueue', `training-group:${group.id}`))?.type).toBe('training-group');
      const exercise = await db.get('exercises', catalog.exerciseIds[0]);
      expect(exercise?.trainingGroupIds).toEqual([group.id]);
      expect(exercise?.movement).toBe('unclassified');
      expect(exercise && 'importGroup' in exercise).toBeFalse();
    } finally {
      await db.delete('trainingGroups', group.id);
      await db.delete('syncQueue', `training-group:${group.id}`);
      for (const id of catalog.exerciseIds) {
        await db.delete('exercises', id);
        await db.delete('syncQueue', `exercise:${id}`);
      }
      await db.delete('catalogs', catalog.id);
      await db.delete('syncQueue', `catalog:${catalog.id}`);
    }
  });
});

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

  it('resets weekly focus at Monday midnight in São Paulo and lists all remaining regions', () => {
    store.exercises.update(items => [...items, {
      id: 'extension', name: 'Extensão', trainingGroupIds: [triceps.id],
      targetRegions: ['Cabeça lateral'], muscleGroups: ['triceps'], movement: 'push'
    }]);
    const sunday = completedWorkout('2026-12-14T02:59:59.000Z', biceps.id);
    store.workouts.set([sunday]);
    expect(store.weeklyFocus(new Date('2026-12-14T02:59:59.000Z'))).not.toBeNull();
    expect(store.weeklyFocus(new Date('2026-12-14T03:00:00.000Z'))).toBeNull();
    const monday = completedWorkout('2026-12-14T03:00:00.000Z', biceps.id);
    store.workouts.set([sunday, monday, {
      ...monday, id: 'future', startedAt: '2026-12-14T04:00:00.000Z'
    }, { ...monday, id: 'active', status: 'active' }]);
    expect(store.weeklyFocus(new Date('2026-12-14T03:01:00.000Z'))?.map(item =>
      [item.group.id, item.regions])).toEqual([
      ['test-biceps', ['Cabeça curta', 'Braquial']],
      ['test-triceps', ['Cabeça longa', 'Cabeça lateral', 'Cabeça medial']]
    ]);
  });

  it('shows remaining strength regions after a cardio session but ignores active sessions', () => {
    const cardio = { ...completedWorkout('2026-12-14T03:00:00.000Z', ''), kind: 'cardio' as const, exercises: [] };
    const now = new Date('2026-12-14T04:00:00.000Z');
    store.workouts.set([{ ...cardio, status: 'active' }]);
    expect(store.weeklyFocus(now)).toBeNull();
    store.workouts.set([cardio]);
    expect(store.weeklyFocus(now)?.length).toBe(2);
  });

  it('keeps the previous-week report while recommending the new week on Monday', () => {
    store.workouts.set([completedWorkout('2025-01-07T12:00:00.000Z', biceps.id)]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-13T12:00:00.000Z')
    );

    expect(recommendation.isMonday).toBeTrue();
    expect(store.previousWeekReport(new Date('2025-01-13T12:00:00.000Z'))).toEqual(['Tríceps']);
    expect(recommendation.group?.id).toBe(biceps.id);
  });

  it('prioritizes an untrained group over unfinished regions of a trained group', () => {
    store.workouts.set([completedWorkout('2025-01-10T12:00:00.000Z', biceps.id)]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-10T18:00:00.000Z')
    );

    expect(recommendation.group?.id).toBe(triceps.id);
  });

  it('recognizes old starter workout snapshots after regrouping and in the personal copy', () => {
    const bicepExercise = essencialExercises[19];
    const tricepExercise = essencialExercises[23];
    const bicepGroup = essencialGroups.find(group => group.id === bicepExercise.trainingGroupIds?.[0])!;
    const tricepGroup = essencialGroups.find(group => group.id === tricepExercise.trainingGroupIds?.[0])!;
    const personalPrefix = 'personal-essential-7-';
    const personalExercises = [bicepExercise, tricepExercise].map(item => ({
      ...item, id: personalPrefix + item.id, trainingGroupIds: item.trainingGroupIds?.map(id => personalPrefix + id)
    }));
    const personalGroups = [bicepGroup, tricepGroup].map(group => ({ ...group, id: personalPrefix + group.id }));
    const source = {
      id: essencialCatalogId, name: 'Frango Essencial', gymNames: [],
      exerciseIds: [bicepExercise.id, tricepExercise.id], order: 0, createdAt: ''
    };
    const personal = {
      ...source, id: 'catalog-frango-essencial-user-7', exerciseIds: personalExercises.map(item => item.id)
    };
    store.trainingGroups.set([bicepGroup, tricepGroup, ...personalGroups]);
    store.exercises.set([bicepExercise, tricepExercise, ...personalExercises]);
    store.catalogs.set([source, personal]);
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', bicepGroup.id);
    workout.catalogId = essencialCatalogId;
    workout.exercises[0].exerciseId = bicepExercise.id;
    workout.exercises[0].exerciseSnapshot = essencialV2Exercises[19];
    store.workouts.set([workout]);
    const now = new Date('2025-01-10T18:00:00.000Z');
    expect(store.nextTrainingRecommendation(now, source.id).group?.id).toBe(tricepGroup.id);
    expect(store.nextTrainingRecommendation(now, personal.id).group?.id).toBe(personalGroups[1].id);

    const unrelated = { ...source, id: 'another-catalog' };
    store.catalogs.set([source, personal, unrelated]);
    expect(store.nextTrainingRecommendation(now, unrelated.id).group?.id).toBe(bicepGroup.id);

    workout.exercises[0].exerciseSnapshot = {
      ...essencialV2Exercises[19], trainingGroupIds: [tricepGroup.id], targetRegions: ['Personalizada']
    };
    store.workouts.set([{ ...workout }]);
    expect(store.nextTrainingRecommendation(now, source.id).group?.id).toBe(bicepGroup.id);
  });

  it('recommends after all selected groups and finds missing regions per group', () => {
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    workout.trainingGroupIds = [triceps.id, biceps.id];
    store.workouts.set([workout]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-10T18:00:00.000Z')
    );

    expect(recommendation.group?.id).toBe(triceps.id);
  });

  it('does not count cardio as a strength-group workout', () => {
    const cardio = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    cardio.kind = 'cardio';
    cardio.trainingGroupIds = [];
    store.workouts.set([cardio]);

    const recommendation = store.nextTrainingRecommendation(
      new Date('2025-01-10T18:00:00.000Z')
    );

    expect(recommendation.reason).toBe('Esse grupo ainda não foi treinado nesta semana');
    expect(recommendation.missingRegions).toEqual(biceps.regions);
  });

  it('suggests remaining required regions after all required groups have been trained', () => {
    const extension: Exercise = {
      id: 'extension', name: 'Extensão', trainingGroupIds: [triceps.id],
      targetRegions: ['Cabeça longa'], muscleGroups: ['triceps'], movement: 'push'
    };
    store.exercises.update(items => [...items, extension]);
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    workout.trainingGroupIds = [biceps.id, triceps.id];
    workout.exercises.push({
      id: 'second', exerciseId: extension.id, sets: [], note: '', seriesCount: 3, maxWeight: 10
    });
    store.workouts.set([workout]);
    const result = store.nextTrainingRecommendation(new Date('2025-01-10T18:00:00'));
    expect(result.group?.id).toBe(biceps.id);
    expect(result.missingRegions).toEqual(['Cabeça curta', 'Braquial']);
  });

  it('does not penalize optional-only regions or groups but still suggests optional exercises', () => {
    const optional: Exercise = {
      id: 'optional', name: 'Opcional', trainingGroupIds: [biceps.id],
      targetRegions: ['Braquial'], muscleGroups: ['biceps'], movement: 'pull'
    };
    const other: Exercise = {
      id: 'other', name: 'Tríceps', trainingGroupIds: [triceps.id],
      targetRegions: ['Cabeça longa'], muscleGroups: ['triceps'], movement: 'push'
    };
    store.exercises.set([inclineCurl, optional, other]);
    store.catalogs.set([{
      id: 'test-catalog', name: 'Teste', gymNames: [], exerciseIds: [inclineCurl.id, optional.id, other.id],
      optionalExerciseIds: [optional.id, other.id], order: 0, createdAt: '2025-01-01'
    }]);
    const workout = { ...completedWorkout('2025-01-10T12:00:00.000Z', biceps.id), catalogId: 'test-catalog' };
    expect(store.missingWorkoutRegions(workout)[0].regions).toEqual(['Cabeça curta']);
    const optionalGroupWorkout = { ...workout, trainingGroupIds: [triceps.id], exercises: [] };
    expect(store.missingWorkoutRegions(optionalGroupWorkout)).toEqual([]);
    expect(store.nextWorkoutExercise(optionalGroupWorkout)?.exercise).toEqual(other);
    const requiredShort: Exercise = { ...inclineCurl, id: 'short', targetRegions: ['Cabeça curta'] };
    store.exercises.update(items => [...items, requiredShort]);
    store.catalogs.update(items => items.map(catalog => ({ ...catalog, exerciseIds: [...catalog.exerciseIds, 'short'] })));
    workout.exercises.push({ id: 'short-entry', exerciseId: 'short', sets: [], note: '', seriesCount: 3, maxWeight: 10 });
    expect(store.missingWorkoutRegions(workout)).toEqual([]);
    expect(store.nextWorkoutExercise(workout)).toEqual({
      group: biceps, regions: ['Braquial'], exercise: optional, nextGroup: false, optional: true
    });
    store.workouts.set([workout]);
    const recommendation = store.nextTrainingRecommendation(new Date('2025-01-10T18:00:00'), 'test-catalog');
    expect(recommendation.reason).toBe('Sugestão opcional');
    expect(recommendation.group?.id).toBe(biceps.id);
    expect(store.previousWeekReport(new Date('2025-01-13T12:00:00.000Z'))).toEqual([]);
  });

  it('still requires a region when it has a non-optional exercise as well', () => {
    const optional = { ...inclineCurl, id: 'optional' };
    store.exercises.set([inclineCurl, optional]);
    store.catalogs.set([{
      id: 'test-catalog', name: 'Teste', gymNames: [], exerciseIds: [inclineCurl.id, optional.id],
      optionalExerciseIds: [optional.id], order: 0, createdAt: '2025-01-01'
    }]);
    const workout = { ...completedWorkout('2025-01-10T12:00:00.000Z', biceps.id), catalogId: 'test-catalog', exercises: [] };
    expect(store.missingWorkoutRegions(workout)[0].regions).toContain('Cabeça longa');
  });

  it('persists optional choices and remaps them when copying a catalog', async () => {
    const db = await getDatabase();
    const exercise = { ...inclineCurl, trainingGroupIds: [] };
    const catalog = {
      id: 'optional-copy-test', name: 'Teste', gymNames: [], exerciseIds: [exercise.id],
      optionalExerciseIds: [exercise.id], order: 0, createdAt: '2025-01-01'
    };
    store.exercises.set([exercise]);
    let copyId = '';
    let copyExerciseId = '';
    try {
      await store.saveCatalog(catalog);
      expect((await db.get('catalogs', catalog.id))?.optionalExerciseIds).toEqual([exercise.id]);
      expect((await db.get('syncQueue', `catalog:${catalog.id}`))).toBeDefined();
      await expectAsync(store.saveCatalog({ ...catalog, optionalExerciseIds: ['missing'] })).toBeRejected();
      const copy = await store.duplicateCatalog(catalog, 'Cópia', []);
      copyId = copy.id;
      copyExerciseId = copy.exerciseIds[0];
      expect(copyExerciseId).not.toBe(exercise.id);
      expect((await db.get('catalogs', copy.id))?.optionalExerciseIds).toEqual([copyExerciseId]);
    } finally {
      await db.delete('catalogs', catalog.id);
      await db.delete('syncQueue', `catalog:${catalog.id}`);
      if (copyId) {
        await db.delete('catalogs', copyId);
        await db.delete('syncQueue', `catalog:${copyId}`);
      }
      if (copyExerciseId) {
        await db.delete('exercises', copyExerciseId);
        await db.delete('syncQueue', `exercise:${copyExerciseId}`);
      }
    }
  });

  it('saves an exercise and its catalog-specific optional setting together', async () => {
    const db = await getDatabase();
    const exercise = { ...inclineCurl, id: 'editor-optional-test' };
    const catalog = {
      id: 'editor-catalog-test', name: 'Teste', gymNames: [], exerciseIds: [exercise.id],
      order: 0, createdAt: '2025-01-01'
    };
    try {
      await db.put('exercises', exercise);
      await db.put('catalogs', catalog);
      await store.saveExercise({ ...exercise, name: 'Atualizado' }, { catalogId: catalog.id, optional: true });
      expect((await db.get('exercises', exercise.id))?.name).toBe('Atualizado');
      expect((await db.get('catalogs', catalog.id))?.optionalExerciseIds).toEqual([exercise.id]);
      expect((await db.get('syncQueue', `catalog:${catalog.id}`))?.previousCatalog).toEqual(catalog);
      await store.saveExercise(exercise, { catalogId: catalog.id, optional: false });
      expect((await db.get('catalogs', catalog.id))?.optionalExerciseIds).toBeUndefined();
      await expectAsync(store.saveExercise({ ...exercise, name: 'Não salvar' },
        { catalogId: 'missing', optional: true })).toBeRejected();
      expect((await db.get('exercises', exercise.id))?.name).toBe(exercise.name);
    } finally {
      await db.delete('exercises', exercise.id);
      await db.delete('catalogs', catalog.id);
      await db.delete('syncQueue', `exercise:${exercise.id}`);
      await db.delete('syncQueue', `catalog:${catalog.id}`);
    }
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

  it('suggests unfinished regions of the last exercised group before other selected groups', () => {
    const shortCurl: Exercise = { ...inclineCurl, id: 'short-curl', targetRegions: ['Cabeça curta'] };
    const tricepsExercise: Exercise = {
      ...inclineCurl, id: 'triceps-exercise', trainingGroupIds: [triceps.id], targetRegions: ['Cabeça longa']
    };
    store.exercises.set([tricepsExercise, shortCurl, inclineCurl]);
    const workout = completedWorkout('2025-01-10T12:00:00.000Z', biceps.id);
    workout.trainingGroupIds = [triceps.id, biceps.id];
    expect(store.nextWorkoutExercise(workout)?.exercise?.id).toBe('short-curl');
    workout.exercises.push({
      id: 'triceps-entry', exerciseId: tricepsExercise.id, sets: [], note: '', seriesCount: 3, maxWeight: 10
    });
    const lateral: Exercise = { ...tricepsExercise, id: 'lateral', targetRegions: ['Cabeça lateral'] };
    store.exercises.update(items => [...items, lateral]);
    expect(store.nextWorkoutExercise(workout)?.exercise?.id).toBe('lateral');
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
