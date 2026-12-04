import { WorkoutStore } from './workout-store.service';
import { Exercise, TrainingGroup, Workout } from './models';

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
});
