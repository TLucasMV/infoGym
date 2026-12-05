export const muscleGroups = [
  'chest',
  'upper-back',
  'lower-back',
  'shoulders',
  'biceps',
  'triceps',
  'forearms',
  'core',
  'quadriceps',
  'hamstrings',
  'glutes',
  'calves'
] as const;

export type MuscleGroup = (typeof muscleGroups)[number];

export interface Gym {
  id: string;
  name: string;
  createdAt: string;
}

export interface TrainingGroup {
  id: string;
  name: string;
  regions: string[];
  createdAt: string;
  custom?: boolean;
}

export interface Exercise {
  id: string;
  name: string;
  trainingGroupIds?: string[];
  targetRegions?: string[];
  muscleGroups: MuscleGroup[];
  movement: 'push' | 'pull' | 'legs' | 'core';
  equipment?: string;
  equipmentCategory?: 'machine' | 'free' | 'bodyweight';
  custom?: boolean;
}

export interface WorkoutSet {
  id: string;
  weight: number;
  reps: number;
  rpe?: number;
  completed: boolean;
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  sets: WorkoutSet[];
  seriesCount?: number | null;
  maxWeight?: number | null;
  note: string;
}

export function isExerciseRecorded(entry: WorkoutExercise): boolean {
  if (entry.seriesCount !== undefined || entry.maxWeight !== undefined) {
    return Number.isInteger(entry.seriesCount) && (entry.seriesCount ?? 0) > 0 &&
      typeof entry.maxWeight === 'number' && Number.isFinite(entry.maxWeight) && entry.maxWeight >= 0;
  }
  return entry.sets.some((set) => set.completed);
}

export interface CardioSession {
  type: 'caminhada' | 'corrida' | 'bicicleta' | 'eliptico' | 'remador' | 'escada' | 'outro';
  durationMinutes: number;
  distanceKm?: number;
  calories?: number;
  averageHeartRate?: number;
  intensity?: 'leve' | 'moderada' | 'intensa';
}

export interface Workout {
  id: string;
  gymId: string;
  kind: 'strength' | 'cardio';
  trainingGroupIds?: string[];
  cardio?: CardioSession;
  startedAt: string;
  endedAt?: string;
  status: 'active' | 'completed';
  exercises: WorkoutExercise[];
  note: string;
  imageIds: string[];
  updatedAt: string;
}

export interface StoredImage {
  id: string;
  workoutId: string;
  name: string;
  mimeType: string;
  blob: Blob;
  createdAt: string;
}

export interface SyncQueueItem {
  id: string;
  type: 'workout' | 'image' | 'gym' | 'exercise' | 'training-group';
  entityId: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
  deleted?: boolean;
}
