import { seedExercises, seedTrainingGroups } from './seed-data';
import { catalogExercises, catalogGroups, previousCatalogExerciseId } from './exercise-catalog';
import { essencialCatalogId, WorkoutStore } from './workout-store.service';
import { legacyExercises, legacyTrainingGroups } from './seed-data';
import { essencialExercises, essencialGroups } from './frango-essencial';
import { essencialBenchGif } from './frango-essencial-bench-gif';
import { getDatabase } from './database';

describe('Starter exercise catalog', () => {
  it('adds the verified GIF only to an unchanged exercise and snapshots old workouts', async () => {
    const db = await getDatabase();
    const exercise = essencialExercises[4];
    const original = exercise;
    const marker = 'frango-gif-test';
    const workoutId = 'frango-gif-test-workout';
    const savedExercise = await db.get('exercises', exercise.id);
    const savedCatalog = await db.get('catalogs', essencialCatalogId);
    const savedQueue = await db.get('syncQueue', `exercise:${exercise.id}`);
    try {
      await db.delete('metadata', marker);
      await db.delete('syncQueue', `exercise:${exercise.id}`);
      await db.put('exercises', original);
      await db.put('catalogs', {
        id: essencialCatalogId, name: 'Frango Essencial', gymNames: [], exerciseIds: [exercise.id],
        order: 0, createdAt: '2025-01-01'
      });
      await db.put('workouts', {
        id: workoutId, gymId: '', kind: 'strength', status: 'completed',
        startedAt: '2025-01-01', updatedAt: '2025-01-01', note: '', imageIds: [],
        exercises: [{ id: 'entry', exerciseId: exercise.id, sets: [], note: '' }]
      });
      const store = new WorkoutStore();
      await store.migrateEssentialGif(marker);
      expect((await db.get('exercises', exercise.id))?.imageDataUrl).toBe(essencialBenchGif);
      expect((await db.get('syncQueue', `exercise:${exercise.id}`))?.previousExercise).toEqual(original);
      expect((await db.get('workouts', workoutId))?.exercises[0].exerciseSnapshot).toEqual(original);
      await db.delete('metadata', marker);
      await db.delete('syncQueue', `exercise:${exercise.id}`);
      await db.put('exercises', { ...original, name: 'Meu exercício' });
      await store.migrateEssentialGif(marker);
      expect((await db.get('exercises', exercise.id))?.imageDataUrl).toBeUndefined();
      expect(await db.get('syncQueue', `exercise:${exercise.id}`)).toBeUndefined();
    } finally {
      await db.delete('metadata', marker);
      await db.delete('workouts', workoutId);
      await db.delete('syncQueue', `workout:${workoutId}`);
      if (savedExercise) await db.put('exercises', savedExercise); else await db.delete('exercises', exercise.id);
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', essencialCatalogId);
      if (savedQueue) await db.put('syncQueue', savedQueue); else await db.delete('syncQueue', `exercise:${exercise.id}`);
    }
  });

  it('adds Frango Essencial once without overwriting existing edits', async () => {
    const db = await getDatabase();
    const markerKey = 'frango-essencial-seeded';
    const savedMarker = await db.get('metadata', markerKey);
    const savedCatalog = await db.get('catalogs', essencialCatalogId);
    const savedExercises = await Promise.all(essencialExercises.map(exercise => db.get('exercises', exercise.id)));
    const savedGroups = await Promise.all(essencialGroups.map(group => db.get('trainingGroups', group.id)));
    try {
      await db.delete('metadata', markerKey);
      await db.delete('catalogs', essencialCatalogId);
      for (const exercise of essencialExercises) await db.delete('exercises', exercise.id);
      for (const group of essencialGroups) await db.delete('trainingGroups', group.id);
      const store = new WorkoutStore();
      await store.initialize();
      const catalog = store.catalogs().find(item => item.id === essencialCatalogId);
      expect(catalog?.name).toBe('Frango Essencial');
      expect(catalog?.exerciseIds.length).toBe(49);
      expect(store.exercise(essencialExercises[4].id)?.imageDataUrl).toBe(essencialBenchGif);
      expect(essencialExercises.every(exercise =>
        exercise.muscleGroups.length && exercise.trainingGroupIds?.every(id =>
          essencialGroups.some(group => group.id === id && exercise.targetRegions?.every(region => group.regions.includes(region)))
        )
      )).toBeTrue();
      await db.put('exercises', { ...essencialExercises[0], name: 'Nome editado' });
      await db.put('catalogs', { ...catalog!, name: 'Catálogo editado', exerciseIds: [] });
      const reopened = new WorkoutStore();
      await reopened.initialize();
      expect(reopened.exercise(essencialExercises[0].id)?.name).toBe('Nome editado');
      expect(reopened.catalogs().find(item => item.id === essencialCatalogId)?.name).toBe('Catálogo editado');
      expect(reopened.catalogs().find(item => item.id === essencialCatalogId)?.exerciseIds).toEqual([]);
    } finally {
      if (savedMarker) await db.put('metadata', savedMarker); else await db.delete('metadata', markerKey);
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', essencialCatalogId);
      for (const [index, exercise] of essencialExercises.entries()) {
        if (savedExercises[index]) await db.put('exercises', savedExercises[index]!);
        else await db.delete('exercises', exercise.id);
      }
      for (const [index, group] of essencialGroups.entries()) {
        if (savedGroups[index]) await db.put('trainingGroups', savedGroups[index]!);
        else await db.delete('trainingGroups', group.id);
      }
    }
  });

  it('contains at least one exercise for every default group region', () => {
    const uncovered: string[] = [];
    for (const group of seedTrainingGroups) {
      for (const region of group.regions) {
        const covered = seedExercises.some(
          (exercise) =>
            exercise.trainingGroupIds?.includes(group.id) &&
            exercise.targetRegions?.includes(region)
        );
        if (!covered) {
          uncovered.push(`${group.name}: ${region}`);
        }
      }
    }

    expect(uncovered).toEqual([]);
  });

  it('covers the requested groups with categorized equipment options', () => {
    expect(catalogGroups.map((group) => group.name)).toEqual([
      'Costas', 'Peito', 'Bíceps', 'Tríceps', 'Ombro', 'Posterior de Coxa',
      'Quadríceps', 'Antebraço', 'Variados'
    ]);
    expect(new Set(catalogExercises.map((exercise) => exercise.id)).size).toBe(catalogExercises.length);
    for (const group of catalogGroups) {
      for (const region of group.regions) {
        expect(catalogExercises.some((exercise) =>
          exercise.trainingGroupIds?.includes(group.id) && exercise.targetRegions?.includes(region)
        )).withContext(`${group.name}: ${region}`).toBeTrue();
      }
    }
    expect(catalogExercises.every((exercise) => exercise.equipment && exercise.equipmentCategory)).toBeTrue();
    const chest = catalogExercises.filter((exercise) =>
      exercise.trainingGroupIds?.includes('catalog-chest') && exercise.targetRegions?.includes('Peito médio')
    );
    expect(chest.map((exercise) => exercise.equipmentCategory)).toContain('free');
    expect(chest.map((exercise) => exercise.equipmentCategory)).toContain('machine');
  });

  it('keeps old records for history while hiding unchanged legacy groups and exercises', () => {
    const store = new WorkoutStore();
    store.trainingGroups.set(seedTrainingGroups);
    store.exercises.set(seedExercises);
    expect(store.selectableTrainingGroups().map((group) => group.id).sort())
      .toEqual(catalogGroups.map((group) => group.id).sort());
    expect(store.selectableExercises().length).toBe(catalogExercises.length);
    expect(store.trainingGroup(legacyTrainingGroups[0].id)).toEqual(legacyTrainingGroups[0]);
    expect(store.exercise(legacyExercises[0].id)).toEqual(legacyExercises[0]);
  });

  it('keeps each previous default exercise available with its recorded history', () => {
    const previousIds = new Set(catalogExercises.map((exercise) => previousCatalogExerciseId(exercise.id)));
    expect(legacyExercises.filter((exercise) => !previousIds.has(exercise.id))).toEqual([]);
  });

  it('retains edited legacy groups and groups used by custom exercises', () => {
    const store = new WorkoutStore();
    const edited = { ...legacyTrainingGroups[0], regions: ['Região personalizada'] };
    const custom = {
      ...legacyExercises[0], id: 'custom-test', custom: true,
      trainingGroupIds: [legacyTrainingGroups[1].id]
    };
    store.trainingGroups.set([edited, legacyTrainingGroups[1], ...catalogGroups]);
    store.exercises.set([...seedExercises, custom]);
    expect(store.selectableTrainingGroups()).toContain(edited);
    expect(store.selectableTrainingGroups()).toContain(legacyTrainingGroups[1]);
    expect(store.selectableExercises()).toContain(custom);
  });
});
