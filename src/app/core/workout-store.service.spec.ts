import { WorkoutStore } from './workout-store.service';
import { Exercise, isExerciseRecorded, TrainingGroup, Workout } from './models';

describe('WorkoutStore recommendations', () => {
  const biceps: TrainingGroup = {
    id: 'group-biceps',
    name: 'Bíceps',
    regions: ['Cabeça longa', 'Cabeça curta', 'Braquial'],
    createdAt: '2025-01-01T00:00:00.000Z'
  };
  const triceps: TrainingGroup = {
    id: 'group-triceps',
    name: 'Tríceps',
    regions: ['Cabeça longa', 'Cabeça lateral', 'Cabeça medial'],
    createdAt: '2025-01-01T00:00:00.000Z'
  };
  const inclineCurl: Exercise = {
    id: 'incline-curl',
    name: 'Rosca inclinada',
    trainingGroupIds: ['group-biceps'],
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
