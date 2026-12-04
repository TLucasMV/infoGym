import { seedExercises, seedTrainingGroups } from './seed-data';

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
});
