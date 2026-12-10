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
  'adductors',
  'glutes',
  'calves'
] as const;

export type MuscleGroup = (typeof muscleGroups)[number];

export interface Gym {
  id: string;
  name: string;
  createdAt: string;
}

export interface ExerciseCatalog {
  id: string;
  name: string;
  gymNames: string[];
  exerciseIds: string[];
  optionalExerciseIds?: string[];
  order: number;
  createdAt: string;
  publishedShareId?: string;
  followedShareId?: string;
  followedOwnerName?: string;
  detachedShareId?: string;
}

export interface TrainingGroup {
  id: string;
  name: string;
  regions: string[];
  createdAt: string;
  custom?: boolean;
  followedShareId?: string;
}

export interface Exercise {
  id: string;
  name: string;
  trainingGroupIds?: string[];
  targetRegions?: string[];
  muscleGroups: MuscleGroup[];
  movement: 'push' | 'pull' | 'legs' | 'core' | 'unclassified';
  equipment?: string;
  equipmentCategory?: 'machine' | 'free' | 'bodyweight';
  imageDataUrl?: string;
  custom?: boolean;
  followedShareId?: string;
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
  exerciseSnapshot?: Exercise;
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
  catalogId?: string;
  catalogName?: string;
  kind: 'strength' | 'cardio';
  trainingGroupIds?: string[];
  trainingGroupNames?: string[];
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
  changeId?: string;
  type: 'workout' | 'image' | 'gym' | 'exercise' | 'training-group' | 'catalog';
  entityId: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
  deleted?: boolean;
  previousExercise?: Exercise | null;
  previousCatalog?: ExerciseCatalog | null;
  essentialGroupCreate?: boolean;
}

export function catalogSyncChange(
  catalog: ExerciseCatalog, previous: ExerciseCatalog | null, pending?: SyncQueueItem
): SyncQueueItem {
  return {
    id: `catalog:${catalog.id}`, type: 'catalog', entityId: catalog.id,
    createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(),
    previousCatalog: pending ? pending.previousCatalog : previous
  };
}
