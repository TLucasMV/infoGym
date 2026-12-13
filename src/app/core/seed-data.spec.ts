import { seedExercises, seedTrainingGroups } from './seed-data';
import { catalogExercises, catalogGroups, previousCatalogExerciseId } from './exercise-catalog';
import { essencialCatalogId, WorkoutStore } from './workout-store.service';
import { legacyExercises, legacyTrainingGroups } from './seed-data';
import { essencialExercises, essencialGroups, essencialV2Exercises, essencialV2Groups, previousEssencialExercises } from './frango-essencial';
import { essencialBenchGif } from './frango-essencial-bench-gif';
import { essencialOpenAnimations } from './frango-essencial-open-animations';
import { essencialAnimations } from './frango-essencial-animations';
import { getDatabase } from './database';

describe('Starter exercise catalog', () => {
  it('organizes the starter catalog into ten groups while preserving existing exercise IDs', () => {
    expect(essencialGroups.map(group => group.name)).toEqual([
      'Ombros', 'Core', 'Trapézio e antebraço', 'Peito', 'Costas',
      'Bíceps', 'Tríceps', 'Quadríceps', 'Posteriores da coxa', 'Glúteos e panturrilhas'
    ]);
    expect(essencialExercises.length).toBe(61);
    for (const [index, exercise] of essencialExercises.slice(0, 49).entries()) {
      expect(exercise.id).toBe(previousEssencialExercises[index].id);
    }
    expect(essencialExercises.find(exercise => exercise.name === 'Prancha')?.trainingGroupIds)
      .toEqual([essencialGroups.find(group => group.name === 'Core')!.id]);
    expect(essencialExercises.find(exercise => exercise.name === 'Cadeira adutora')?.trainingGroupIds)
      .toEqual([essencialGroups.find(group => group.name === 'Glúteos e panturrilhas')!.id]);
  });

  it('upgrades old groups without replacing images, edits, pending changes or workout history', async () => {
    const db = await getDatabase();
    const marker = 'frango-groups-v2-test';
    const workoutId = 'frango-groups-v2-workout';
    const originals = [previousEssencialExercises[19], previousEssencialExercises[20], previousEssencialExercises[21]];
    const target = essencialV2Groups.find(group => group.name === 'Bíceps')!;
    const oldGroup = {
      id: 'frango-essencial-group-4', name: 'Braços',
      regions: [...new Set(previousEssencialExercises.filter(exercise =>
        exercise.trainingGroupIds?.includes('frango-essencial-group-4')).flatMap(exercise => exercise.targetRegions ?? []))],
      createdAt: '2025-01-01T00:00:00.000Z', custom: true
    };
    const savedCatalog = await db.get('catalogs', essencialCatalogId);
    const savedGroups = await Promise.all([oldGroup.id, target.id].map(id => db.get('trainingGroups', id)));
    const savedGroupQueues = await Promise.all([oldGroup.id, target.id].map(id => db.get('syncQueue', `training-group:${id}`)));
    const savedExercises = await Promise.all(originals.map(item => db.get('exercises', item.id)));
    const savedQueues = await Promise.all(originals.map(item => db.get('syncQueue', `exercise:${item.id}`)));
    const before = { ...originals[0], name: 'Meu nome', imageDataUrl: 'data:image/png;base64,c2F2ZWQ=' };
    try {
      await db.delete('metadata', marker);
      for (const item of originals) await db.delete('syncQueue', `exercise:${item.id}`);
      for (const id of [oldGroup.id, target.id]) await db.delete('syncQueue', `training-group:${id}`);
      await db.delete('trainingGroups', target.id);
      await db.put('trainingGroups', oldGroup);
      await db.put('exercises', before);
      await db.put('exercises', { ...originals[1], targetRegions: ['Personalizada'] });
      await db.put('exercises', originals[2]);
      await db.put('syncQueue', {
        id: `exercise:${originals[2].id}`, type: 'exercise', entityId: originals[2].id,
        createdAt: '2025-01-01', attempts: 0, changeId: 'pending'
      });
      await db.put('catalogs', {
        id: essencialCatalogId, name: 'Frango Essencial', gymNames: [],
        exerciseIds: originals.map(item => item.id), order: 0, createdAt: '2025-01-01'
      });
      await db.put('workouts', {
        id: workoutId, gymId: '', catalogId: essencialCatalogId, kind: 'strength', status: 'active',
        trainingGroupIds: [oldGroup.id],
        startedAt: '2025-01-01', updatedAt: '2025-01-01', note: '', imageIds: [],
        exercises: [{ id: 'entry', exerciseId: before.id, sets: [], note: '' }]
      });
      const store = new WorkoutStore();
      await store.migrateEssentialGroups(marker);
      expect(await db.get('exercises', before.id)).toEqual(before);
      expect(await db.get('metadata', marker)).toBeUndefined();
      const active = (await db.get('workouts', workoutId))!;
      await db.put('workouts', { ...active, status: 'completed' });
      await db.put('trainingGroups', { ...oldGroup, name: 'Meu grupo' });
      await store.migrateEssentialGroups(marker);
      expect(await db.get('exercises', before.id)).toEqual(before);
      await db.delete('metadata', marker);
      await db.put('trainingGroups', oldGroup);
      await store.migrateEssentialGroups(marker);
      expect(await db.get('exercises', before.id)).toEqual({ ...before, trainingGroupIds: [target.id] });
      expect((await db.get('syncQueue', `exercise:${before.id}`))?.previousExercise).toEqual(before);
      expect((await db.get('workouts', workoutId))?.exercises[0].exerciseSnapshot).toEqual(before);
      expect((await db.get('exercises', originals[1].id))?.targetRegions).toEqual(['Personalizada']);
      expect((await db.get('exercises', originals[2].id))?.trainingGroupIds).toEqual(originals[2].trainingGroupIds);
      expect(await db.get('metadata', marker)).toBeUndefined();
      expect(await db.get('trainingGroups', oldGroup.id)).toEqual(oldGroup);
      expect(await db.get('trainingGroups', target.id)).toEqual(target);
      expect((await db.get('syncQueue', `training-group:${target.id}`))?.essentialGroupCreate).toBeTrue();
      await db.delete('syncQueue', `exercise:${originals[2].id}`);
      await store.migrateEssentialGroups(marker);
      expect((await db.get('exercises', originals[2].id))?.trainingGroupIds).toEqual([target.id]);
      expect(await db.get('metadata', marker)).toBeDefined();
    } finally {
      await db.delete('metadata', marker);
      await db.delete('workouts', workoutId);
      await db.delete('syncQueue', `workout:${workoutId}`);
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', essencialCatalogId);
      for (const [index, id] of [oldGroup.id, target.id].entries()) {
        if (savedGroups[index]) await db.put('trainingGroups', savedGroups[index]!); else await db.delete('trainingGroups', id);
        if (savedGroupQueues[index]) await db.put('syncQueue', savedGroupQueues[index]!); else await db.delete('syncQueue', `training-group:${id}`);
      }
      for (const [index, item] of originals.entries()) {
        if (savedExercises[index]) await db.put('exercises', savedExercises[index]!); else await db.delete('exercises', item.id);
        if (savedQueues[index]) await db.put('syncQueue', savedQueues[index]!); else await db.delete('syncQueue', `exercise:${item.id}`);
      }
    }
  });

  it('migrates existing starter workouts safely after an active workout is finished', async () => {
    const db = await getDatabase();
    const marker = 'frango-essencial-v3-test';
    const workoutId = 'frango-essencial-v3-test-workout';
    const original = essencialV2Exercises[11];
    const oldGroup = essencialV2Groups.find(item => item.id === original.trainingGroupIds?.[0])!;
    const exerciseIds = [original.id, ...essencialExercises.slice(49).map(item => item.id)];
    const groupIds = [...essencialV2Groups, ...essencialGroups].map(item => item.id);
    const savedCatalog = await db.get('catalogs', essencialCatalogId);
    const savedExercises = await Promise.all(exerciseIds.map(id => db.get('exercises', id)));
    const savedGroups = await Promise.all(groupIds.map(id => db.get('trainingGroups', id)));
    const queueIds = [
      `catalog:${essencialCatalogId}`, `workout:${workoutId}`,
      ...exerciseIds.map(id => `exercise:${id}`), ...groupIds.map(id => `training-group:${id}`)
    ];
    const savedQueues = await Promise.all(queueIds.map(id => db.get('syncQueue', id)));
    const catalog = {
      id: essencialCatalogId, name: 'Frango Essencial', gymNames: [], exerciseIds: [original.id],
      optionalExerciseIds: [original.id], order: 0, createdAt: ''
    };
    try {
      await db.delete('metadata', marker);
      for (const id of queueIds) await db.delete('syncQueue', id);
      for (const id of exerciseIds) await db.delete('exercises', id);
      for (const group of essencialGroups) await db.delete('trainingGroups', group.id);
      await db.put('trainingGroups', oldGroup);
      await db.put('exercises', original);
      await db.put('catalogs', catalog);
      await db.put('workouts', {
        id: workoutId, gymId: '', catalogId: catalog.id, kind: 'strength', status: 'active',
        trainingGroupIds: original.trainingGroupIds, startedAt: '', updatedAt: '', note: '', imageIds: [],
        exercises: [{ id: 'entry', exerciseId: original.id, sets: [], note: '' }]
      });
      const store = new WorkoutStore();
      await store.migrateEssentialV3(marker);
      expect(await db.get('metadata', marker)).toBeUndefined();
      expect(await db.get('exercises', original.id)).toEqual(original);
      await db.put('workouts', { ...(await db.get('workouts', workoutId))!, status: 'completed' });
      await store.migrateEssentialV3(marker);
      expect((await db.get('exercises', original.id))?.trainingGroupIds).toEqual(essencialExercises[11].trainingGroupIds);
      expect((await db.get('workouts', workoutId))?.exercises[0].exerciseSnapshot).toEqual(original);
      expect((await db.get('catalogs', catalog.id))?.optionalExerciseIds).toEqual([original.id]);
      expect((await db.get('catalogs', catalog.id))?.exerciseIds.length).toBe(13);
      expect((await db.get('syncQueue', `exercise:${original.id}`))?.previousExercise).toEqual(original);
      expect(await db.get('metadata', marker)).toBeDefined();
    } finally {
      await db.delete('metadata', marker);
      await db.delete('workouts', workoutId);
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', essencialCatalogId);
      for (const [index, id] of exerciseIds.entries()) {
        if (savedExercises[index]) await db.put('exercises', savedExercises[index]!); else await db.delete('exercises', id);
      }
      for (const [index, id] of groupIds.entries()) {
        if (savedGroups[index]) await db.put('trainingGroups', savedGroups[index]!); else await db.delete('trainingGroups', id);
      }
      for (const [index, id] of queueIds.entries()) {
        if (savedQueues[index]) await db.put('syncQueue', savedQueues[index]!); else await db.delete('syncQueue', id);
      }
    }
  });

  it('migrates only unchanged exercises to the bundled animations', async () => {
    const db = await getDatabase();
    const originals = essencialExercises.slice(0, 2);
    const marker = 'frango-open-animation-test';
    const savedExercises = await Promise.all(originals.map(item => db.get('exercises', item.id)));
    const savedQueue = await Promise.all(originals.map(item => db.get('syncQueue', `exercise:${item.id}`)));
    const savedCatalog = await db.get('catalogs', essencialCatalogId);
    try {
      await db.delete('metadata', marker);
      for (const item of originals) await db.delete('syncQueue', `exercise:${item.id}`);
      await db.put('exercises', originals[0]);
      await db.put('exercises', { ...originals[1], name: 'Meu exercício' });
      await db.put('catalogs', {
        id: essencialCatalogId, name: 'Frango Essencial', gymNames: [],
        exerciseIds: originals.map(item => item.id), order: 0, createdAt: '2025-01-01'
      });
      await new WorkoutStore().migrateEssentialAnimations(marker);
      expect((await db.get('exercises', originals[0].id))?.imageDataUrl).toBe(essencialAnimations[originals[0].id]);
      expect((await db.get('syncQueue', `exercise:${originals[0].id}`))?.previousExercise).toEqual(originals[0]);
      expect((await db.get('exercises', originals[1].id))?.name).toBe('Meu exercício');
      expect((await db.get('exercises', originals[1].id))?.imageDataUrl).toBeUndefined();
      await db.delete('metadata', marker);
      await db.delete('syncQueue', `exercise:${originals[0].id}`);
      await db.put('exercises', { ...originals[0], imageDataUrl: 'data:image/png;base64,c2F2ZWQ=' });
      await new WorkoutStore().migrateEssentialAnimations(marker);
      expect((await db.get('exercises', originals[0].id))?.imageDataUrl).toBe('data:image/png;base64,c2F2ZWQ=');
      expect(await db.get('syncQueue', `exercise:${originals[0].id}`)).toBeUndefined();
    } finally {
      await db.delete('metadata', marker);
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', essencialCatalogId);
      for (const [index, item] of originals.entries()) {
        if (savedExercises[index]) await db.put('exercises', savedExercises[index]!);
        else await db.delete('exercises', item.id);
        if (savedQueue[index]) await db.put('syncQueue', savedQueue[index]!);
        else await db.delete('syncQueue', `exercise:${item.id}`);
      }
    }
  });

  it('upgrades previous bundled images while preserving removals, pending edits and history', async () => {
    const db = await getDatabase();
    const originals = essencialExercises.slice(0, 3);
    const marker = 'frango-animation-upgrade-test';
    const workoutId = 'frango-animation-upgrade-workout';
    const savedExercises = await Promise.all(originals.map(item => db.get('exercises', item.id)));
    const savedQueue = await Promise.all(originals.map(item => db.get('syncQueue', `exercise:${item.id}`)));
    const savedCatalog = await db.get('catalogs', essencialCatalogId);
    const previous = { ...originals[0], imageDataUrl: essencialOpenAnimations[originals[0].id] };
    const removed = { ...originals[1], imageDataUrl: undefined };
    try {
      await db.delete('metadata', marker);
      for (const item of originals) await db.delete('syncQueue', `exercise:${item.id}`);
      await db.put('exercises', previous);
      await db.put('exercises', removed);
      await db.put('exercises', originals[2]);
      await db.put('syncQueue', {
        id: `exercise:${originals[2].id}`, type: 'exercise', entityId: originals[2].id,
        createdAt: '2025-01-01', attempts: 0, changeId: 'pending-edit'
      });
      await db.put('catalogs', {
        id: essencialCatalogId, name: 'Frango Essencial', gymNames: [],
        exerciseIds: originals.map(item => item.id), order: 0, createdAt: '2025-01-01'
      });
      await db.put('workouts', {
        id: workoutId, gymId: '', kind: 'strength', status: 'completed',
        startedAt: '2025-01-01', updatedAt: '2025-01-01', note: '', imageIds: [],
        exercises: [{ id: 'entry', exerciseId: previous.id, sets: [], note: '' }]
      });
      const store = new WorkoutStore();
      await store.migrateEssentialAnimations(marker);
      expect((await db.get('exercises', previous.id))?.imageDataUrl).toBe(essencialAnimations[previous.id]);
      expect((await db.get('syncQueue', `exercise:${previous.id}`))?.previousExercise).toEqual(previous);
      expect((await db.get('workouts', workoutId))?.exercises[0].exerciseSnapshot).toEqual(previous);
      expect(await db.get('exercises', removed.id)).toEqual(removed);
      expect(await db.get('exercises', originals[2].id)).toEqual(originals[2]);
      expect((await db.get('syncQueue', `exercise:${originals[2].id}`))?.changeId).toBe('pending-edit');
      await db.put('exercises', originals[0]);
      await db.delete('syncQueue', `exercise:${previous.id}`);
      await store.migrateEssentialAnimations(marker);
      expect(await db.get('exercises', previous.id)).toEqual(originals[0]);
    } finally {
      await db.delete('metadata', marker);
      await db.delete('workouts', workoutId);
      await db.delete('syncQueue', `workout:${workoutId}`);
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', essencialCatalogId);
      for (const [index, item] of originals.entries()) {
        if (savedExercises[index]) await db.put('exercises', savedExercises[index]!);
        else await db.delete('exercises', item.id);
        if (savedQueue[index]) await db.put('syncQueue', savedQueue[index]!);
        else await db.delete('syncQueue', `exercise:${item.id}`);
      }
    }
  });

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
      expect(catalog?.exerciseIds.length).toBe(essencialExercises.length);
      expect(store.exercise(essencialExercises[4].id)?.imageDataUrl).toBe(essencialBenchGif);
      for (const exercise of essencialExercises) {
        expect(store.exercise(exercise.id)?.imageDataUrl).toBe(essencialAnimations[exercise.id]);
      }
      const images = Object.values(essencialAnimations);
      expect(images.filter(image => image.startsWith('data:image/gif;base64,')).length).toBe(47);
      expect(images.filter(image => image.startsWith('data:image/webp;base64,')).length).toBe(1);
      expect(store.exercise('frango-essencial-exercise-47')?.imageDataUrl).toBeUndefined();
      const publication = {
        catalog,
        groups: essencialGroups,
        exercises: essencialExercises.map(exercise => store.exercise(exercise.id))
      };
      expect(new TextEncoder().encode(JSON.stringify(publication)).byteLength).toBeLessThan(8 * 1024 * 1024);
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
