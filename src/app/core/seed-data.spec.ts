import { seedExercises, seedTrainingGroups } from './seed-data';
import { catalogExercises, catalogGroups, previousCatalogExerciseId } from './exercise-catalog';
import { WorkoutStore } from './workout-store.service';
import { legacyExercises, legacyTrainingGroups } from './seed-data';

describe('Starter exercise catalog', () => {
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
