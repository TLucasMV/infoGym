import { computed, Injectable, signal } from '@angular/core';
import { getDatabase } from './database';
import {
  Exercise,
  Gym,
  isExerciseRecorded,
  MuscleGroup,
  StoredImage,
  TrainingGroup,
  Workout,
  WorkoutExercise,
  WorkoutSet
} from './models';
import {
  legacyExercises, legacyTrainingGroups, seedExercises, seedGyms, seedTrainingGroups
} from './seed-data';

const legacyExerciseIds = new Set(legacyExercises.map((exercise) => exercise.id));

function createId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

@Injectable({ providedIn: 'root' })
export class WorkoutStore {
  readonly ready = signal(false);
  readonly revision = signal(0);
  readonly gyms = signal<Gym[]>([]);
  readonly trainingGroups = signal<TrainingGroup[]>([]);
  readonly exercises = signal<Exercise[]>([]);
  readonly workouts = signal<Workout[]>([]);
  readonly selectableTrainingGroups = computed(() => {
    const customizedGroupIds = new Set(
      this.exercises().filter((exercise) => exercise.custom)
        .flatMap((exercise) => exercise.trainingGroupIds ?? [])
    );
    return this.trainingGroups().filter((group) => {
      const original = legacyTrainingGroups.find((candidate) => candidate.id === group.id);
      return !original || group.custom || customizedGroupIds.has(group.id) ||
        group.name !== original.name ||
        group.regions.length !== original.regions.length ||
        group.regions.some((region, index) => region !== original.regions[index]);
    });
  });
  readonly selectableExercises = computed(() => {
    const groupIds = new Set(this.selectableTrainingGroups().map((group) => group.id));
    return this.exercises().filter((exercise) =>
      !legacyExerciseIds.has(exercise.id) || exercise.custom ||
      exercise.trainingGroupIds?.some((id) => groupIds.has(id))
    );
  });
  readonly activeWorkout = computed(() =>
    this.workouts().find((workout) => workout.status === 'active')
  );
  readonly completedWorkouts = computed(() =>
    this.workouts()
      .filter((workout) => workout.status === 'completed')
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  );

  async initialize(): Promise<void> {
    if (this.ready()) {
      return;
    }

    const db = await getDatabase();
    const transaction = db.transaction(['gyms', 'exercises', 'trainingGroups'], 'readwrite');
    for (const gym of seedGyms) {
      const existing = await transaction.objectStore('gyms').get(gym.id);
      if (!existing || (gym.id === 'my-gym' && existing.name === 'My Gym')) {
        await transaction.objectStore('gyms').put(gym);
      }
    }
    for (const exercise of seedExercises) {
      const existing = await transaction.objectStore('exercises').get(exercise.id);
      if (!existing) {
        await transaction.objectStore('exercises').put(exercise);
      }
    }
    for (const group of seedTrainingGroups) {
      const existing = await transaction.objectStore('trainingGroups').get(group.id);
      if (!existing) {
        await transaction.objectStore('trainingGroups').put(group);
      }
    }
    await transaction.done;

    await this.refresh();
    this.ready.set(true);
  }

  async refresh(): Promise<void> {
    const db = await getDatabase();
    const [gyms, trainingGroups, exercises, workouts] = await Promise.all([
      db.getAll('gyms'),
      db.getAll('trainingGroups'),
      db.getAll('exercises'),
      db.getAll('workouts')
    ]);
    this.gyms.set(gyms.sort((a, b) => a.name.localeCompare(b.name)));
    this.trainingGroups.set(
      trainingGroups.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    );
    this.exercises.set(exercises.sort((a, b) => a.name.localeCompare(b.name)));
    this.workouts.set(workouts.sort((a, b) => b.startedAt.localeCompare(a.startedAt)));
  }

  gymName(gymId: string): string {
    return this.gyms().find((gym) => gym.id === gymId)?.name ?? 'Academia não identificada';
  }

  exerciseName(exerciseId: string): string {
    return this.exercises().find((exercise) => exercise.id === exerciseId)?.name ?? 'Exercício';
  }

  exercise(exerciseId: string): Exercise | undefined {
    return this.exercises().find((exercise) => exercise.id === exerciseId);
  }

  trainingGroup(groupId: string): TrainingGroup | undefined {
    return this.trainingGroups().find((group) => group.id === groupId);
  }

  missingWorkoutRegions(workout: Workout): { group: TrainingGroup; regions: string[] }[] {
    return (workout.trainingGroupIds ?? [])
      .map((id) => this.trainingGroup(id))
      .filter((group): group is TrainingGroup => !!group)
      .map((group) => {
        const trained = new Set(workout.exercises.filter(isExerciseRecorded).flatMap((entry) => {
          const exercise = this.exercise(entry.exerciseId);
          return exercise?.trainingGroupIds?.includes(group.id) ? exercise.targetRegions ?? [] : [];
        }));
        return { group, regions: group.regions.filter((region) => !trained.has(region)) };
      })
      .filter((item) => item.regions.length > 0);
  }

  nextWorkoutExercise(workout: Workout): {
    exercise?: Exercise;
    group: TrainingGroup;
    regions: string[];
    nextGroup: boolean;
  } | undefined {
    const missing = this.missingWorkoutRegions(workout);
    const used = new Set(workout.exercises.map((entry) => entry.exerciseId));
    if (missing.length) {
      for (const item of missing) {
        const exercise = this.exercises().find((candidate) =>
          !used.has(candidate.id) &&
          candidate.trainingGroupIds?.includes(item.group.id) &&
          candidate.targetRegions?.some((region) => item.regions.includes(region))
        );
        if (exercise) {
          return { ...item, exercise, nextGroup: false };
        }
      }
      return { ...missing[0], nextGroup: false };
    }

    const selected = new Set(workout.trainingGroupIds ?? []);
    const suggested = this.nextTrainingRecommendation().group;
    const groups = this.selectableTrainingGroups().filter((group) => !selected.has(group.id));
    if (suggested && !selected.has(suggested.id)) {
      groups.sort((a, b) => Number(b.id === suggested.id) - Number(a.id === suggested.id));
    }
    for (const group of groups) {
      const exercise = this.exercises().find((candidate) =>
        !used.has(candidate.id) && candidate.trainingGroupIds?.includes(group.id) &&
        candidate.targetRegions?.some((region) => group.regions.includes(region))
      );
      if (exercise) {
        return { group, regions: group.regions, exercise, nextGroup: true };
      }
    }
    return undefined;
  }

  async addGym(name: string): Promise<Gym> {
    const gym: Gym = {
      id: createId('gym'),
      name: name.trim(),
      createdAt: new Date().toISOString()
    };
    const db = await getDatabase();
    const transaction = db.transaction(['gyms', 'syncQueue'], 'readwrite');
    await transaction.objectStore('gyms').put(gym);
    await transaction.objectStore('syncQueue').put({
      id: `gym:${gym.id}`,
      type: 'gym',
      entityId: gym.id,
      createdAt: gym.createdAt,
      attempts: 0
    });
    await transaction.done;
    this.gyms.update((gyms) => [...gyms, gym].sort((a, b) => a.name.localeCompare(b.name)));
    this.revision.update((value) => value + 1);
    return gym;
  }

  async addExercise(
    name: string,
    muscleGroups: MuscleGroup[],
    movement: Exercise['movement'],
    equipment?: string,
    trainingGroupIds: string[] = [],
    targetRegions: string[] = [],
    equipmentCategory?: Exercise['equipmentCategory']
  ): Promise<Exercise> {
    const exercise: Exercise = {
      id: createId('exercise'),
      name: name.trim(),
      muscleGroups,
      movement,
      trainingGroupIds,
      targetRegions,
      equipment: equipment?.trim() || undefined,
      equipmentCategory,
      custom: true
    };
    const db = await getDatabase();
    const transaction = db.transaction(['exercises', 'syncQueue'], 'readwrite');
    await transaction.objectStore('exercises').put(exercise);
    await transaction.objectStore('syncQueue').put({
      id: `exercise:${exercise.id}`,
      type: 'exercise',
      entityId: exercise.id,
      createdAt: new Date().toISOString(),
      attempts: 0
    });
    await transaction.done;
    this.exercises.update((items) =>
      [...items, exercise].sort((a, b) => a.name.localeCompare(b.name))
    );
    this.revision.update((value) => value + 1);
    return exercise;
  }

  async addTrainingGroup(name: string, regions: string[]): Promise<TrainingGroup> {
    const group: TrainingGroup = {
      id: createId('training-group'),
      name: name.trim(),
      regions,
      createdAt: new Date().toISOString(),
      custom: true
    };
    await this.saveTrainingGroup(group);
    return group;
  }

  async saveTrainingGroup(group: TrainingGroup): Promise<void> {
    const db = await getDatabase();
    const transaction = db.transaction(
      ['trainingGroups', 'exercises', 'syncQueue'],
      'readwrite'
    );
    const existing = await transaction.objectStore('trainingGroups').get(group.id);
    const renamedRegions = new Map<string, string>();
    existing?.regions.forEach((region, index) => {
      if (group.regions[index] && group.regions[index] !== region) {
        renamedRegions.set(region, group.regions[index]);
      }
    });
    await transaction.objectStore('trainingGroups').put(group);
    if (renamedRegions.size) {
      for (const exercise of await transaction.objectStore('exercises').getAll()) {
        if (!exercise.trainingGroupIds?.includes(group.id) || !exercise.targetRegions) {
          continue;
        }
        const updatedExercise = {
          ...exercise,
          targetRegions: exercise.targetRegions.map(
            (region) => renamedRegions.get(region) ?? region
          )
        };
        await transaction.objectStore('exercises').put(updatedExercise);
        await transaction.objectStore('syncQueue').put({
          id: `exercise:${updatedExercise.id}`,
          type: 'exercise',
          entityId: updatedExercise.id,
          createdAt: new Date().toISOString(),
          attempts: 0
        });
      }
    }
    await transaction.objectStore('syncQueue').put({
      id: `training-group:${group.id}`,
      type: 'training-group',
      entityId: group.id,
      createdAt: new Date().toISOString(),
      attempts: 0
    });
    await transaction.done;
    this.trainingGroups.update((groups) =>
      [...groups.filter((item) => item.id !== group.id), group].sort((a, b) =>
        a.name.localeCompare(b.name, 'pt-BR')
      )
    );
    await this.refresh();
    this.revision.update((value) => value + 1);
  }

  async startWorkout(gymId: string, trainingGroupIds: string[]): Promise<Workout> {
    const now = new Date().toISOString();
    const workout: Workout = {
      id: createId('workout'),
      gymId,
      kind: 'strength',
      trainingGroupIds,
      startedAt: now,
      status: 'active',
      exercises: [],
      note: '',
      imageIds: [],
      updatedAt: now
    };
    await this.saveWorkout(workout);
    return workout;
  }

  async startCardioWorkout(gymId: string): Promise<Workout> {
    const now = new Date().toISOString();
    const workout: Workout = {
      id: createId('workout'),
      gymId,
      kind: 'cardio',
      startedAt: now,
      status: 'active',
      exercises: [],
      cardio: {
        type: 'caminhada',
        durationMinutes: 30,
        intensity: 'moderada'
      },
      note: '',
      imageIds: [],
      updatedAt: now
    };
    await this.saveWorkout(workout);
    return workout;
  }

  currentWeekStart(now = new Date()): Date {
    const result = new Date(now);
    const day = result.getDay();
    const distanceFromMonday = day === 0 ? 6 : day - 1;
    result.setDate(result.getDate() - distanceFromMonday);
    result.setHours(0, 0, 0, 0);
    return result;
  }

  previousWeekReport(now = new Date()): string[] {
    const currentStart = this.currentWeekStart(now);
    const previousStart = new Date(currentStart);
    previousStart.setDate(previousStart.getDate() - 7);
    const previousWorkouts = this.completedWorkouts().filter((workout) => {
      const date = new Date(workout.startedAt);
      return workout.kind !== 'cardio' && date >= previousStart && date < currentStart;
    });
    const trained = new Set(
      previousWorkouts.flatMap((workout) => workout.trainingGroupIds ?? [])
    );
    return this.selectableTrainingGroups()
      .filter((group) => !trained.has(group.id))
      .map((group) => group.name);
  }

  nextTrainingRecommendation(now = new Date()): {
    isMonday: boolean;
    group?: TrainingGroup;
    missingRegions: string[];
    reason: string;
  } {
    if (now.getDay() === 1) {
      return {
        isMonday: true,
        missingRegions: this.previousWeekReport(now),
        reason: 'Relatório da semana anterior'
      };
    }

    const weekStart = this.currentWeekStart(now);
    const currentWeek = this.completedWorkouts().filter(
      (workout) => workout.kind !== 'cardio' && new Date(workout.startedAt) >= weekStart
    );
    const activeGroup = this.trainingGroups().find((group) =>
      this.activeWorkout()?.trainingGroupIds?.includes(group.id)
    );
    const mostRecentGroup = this.selectableTrainingGroups().find((group) =>
      currentWeek[0]?.trainingGroupIds?.includes(group.id)
    );
    const focusedGroup = activeGroup ?? mostRecentGroup;

    if (focusedGroup) {
      const trainedRegions = new Set(
        currentWeek
          .filter((workout) => workout.trainingGroupIds?.includes(focusedGroup.id))
          .flatMap((workout) =>
            workout.exercises.flatMap((entry) =>
              isExerciseRecorded(entry)
                ? (this.exercise(entry.exerciseId)?.trainingGroupIds?.includes(focusedGroup.id)
                    ? this.exercise(entry.exerciseId)?.targetRegions ?? []
                    : [])
                : []
            )
          )
      );
      const missingRegions = focusedGroup.regions.filter((region) => !trainedRegions.has(region));
      if (missingRegions.length) {
        return {
          isMonday: false,
          group: focusedGroup,
          missingRegions,
          reason: 'Complete o estímulo que ficou faltando no último treino'
        };
      }

    }

    const trainedGroupIds = new Set(
      currentWeek.flatMap((workout) => workout.trainingGroupIds ?? [])
    );
    const defaultOrder = [
      'catalog-chest',
      'catalog-biceps',
      'catalog-back',
      'catalog-triceps',
      'catalog-shoulders',
      'catalog-quadriceps',
      'catalog-hamstrings'
    ];
    const suggestedUntrained = defaultOrder
      .map((id) => this.selectableTrainingGroups().find((candidate) => candidate.id === id))
      .find((candidate) => candidate && !trainedGroupIds.has(candidate.id));
    const group =
      suggestedUntrained ??
      this.selectableTrainingGroups().find((candidate) => !trainedGroupIds.has(candidate.id)) ??
      focusedGroup ??
      this.selectableTrainingGroups()[0];
    return {
      isMonday: false,
      group,
      missingRegions: group?.regions ?? [],
      reason: group ? 'Esse grupo ainda não foi priorizado nesta semana' : 'Cadastre um grupo de treino'
    };
  }

  exercisesForGroups(groupIds: string[]): Exercise[] {
    if (!groupIds.length) {
      return this.exercises();
    }
    return this.exercises().filter((exercise) =>
      exercise.trainingGroupIds?.some((groupId) => groupIds.includes(groupId))
    );
  }

  addWorkoutExercise(workout: Workout, exerciseId: string): Workout {
    const exercise: WorkoutExercise = {
      id: createId('entry'),
      exerciseId,
      sets: [],
      seriesCount: null,
      maxWeight: null,
      note: ''
    };
    return {
      ...workout,
      exercises: [...workout.exercises, exercise],
      updatedAt: new Date().toISOString()
    };
  }

  createSet(weight = 0, reps = 0): WorkoutSet {
    return {
      id: createId('set'),
      weight,
      reps,
      completed: false
    };
  }

  async saveWorkout(workout: Workout): Promise<void> {
    const updated = { ...workout, updatedAt: new Date().toISOString() };
    const db = await getDatabase();
    const transaction = db.transaction(['workouts', 'syncQueue'], 'readwrite');
    await transaction.objectStore('workouts').put(updated);
    await transaction.objectStore('syncQueue').put({
      id: `workout:${updated.id}`,
      type: 'workout',
      entityId: updated.id,
      createdAt: updated.updatedAt,
      attempts: 0
    });
    await transaction.done;

    this.workouts.update((items) => {
      const found = items.some((item) => item.id === updated.id);
      return found
        ? items.map((item) => (item.id === updated.id ? updated : item))
        : [updated, ...items];
    });
    this.revision.update((value) => value + 1);
  }

  async finishWorkout(workout: Workout): Promise<void> {
    const endedAt = new Date().toISOString();
    await this.saveWorkout({ ...workout, status: 'completed', endedAt });
  }

  async deleteWorkout(workoutId: string): Promise<void> {
    const db = await getDatabase();
    const transaction = db.transaction(['workouts', 'images', 'syncQueue'], 'readwrite');
    const images = await transaction.objectStore('images').index('by-workout').getAll(workoutId);
    const deletedAt = new Date().toISOString();
    for (const image of images) {
      await transaction.objectStore('images').delete(image.id);
      await transaction.objectStore('syncQueue').put({
        id: `image:${image.id}`,
        type: 'image',
        entityId: image.id,
        createdAt: deletedAt,
        attempts: 0,
        deleted: true
      });
    }
    await transaction.objectStore('workouts').delete(workoutId);
    await transaction.objectStore('syncQueue').put({
      id: `workout:${workoutId}`,
      type: 'workout',
      entityId: workoutId,
      createdAt: deletedAt,
      attempts: 0,
      deleted: true
    });
    await transaction.done;
    this.workouts.update((items) => items.filter((item) => item.id !== workoutId));
    this.revision.update((value) => value + 1);
  }

  async addImage(workout: Workout, file: File): Promise<string> {
    const image: StoredImage = {
      id: createId('image'),
      workoutId: workout.id,
      name: file.name,
      mimeType: file.type,
      blob: file,
      createdAt: new Date().toISOString()
    };
    const db = await getDatabase();
    const transaction = db.transaction('images', 'readwrite');
    await transaction.store.put(image);
    await transaction.done;

    await getDatabase().then((database) =>
      database.put('syncQueue', {
        id: `image:${image.id}`,
        type: 'image',
        entityId: image.id,
        createdAt: image.createdAt,
        attempts: 0
      })
    );
    await this.saveWorkout({ ...workout, imageIds: [...workout.imageIds, image.id] });
    return image.id;
  }

  async image(imageId: string): Promise<StoredImage | undefined> {
    const db = await getDatabase();
    return db.get('images', imageId);
  }

  async imagesForWorkout(workoutId: string): Promise<StoredImage[]> {
    const db = await getDatabase();
    return db.getAllFromIndex('images', 'by-workout', workoutId);
  }

  completedMuscles(): Set<MuscleGroup> {
    const completed = new Set<MuscleGroup>();
    const today = new Date().toDateString();
    for (const workout of this.workouts()) {
      if (new Date(workout.startedAt).toDateString() !== today) {
        continue;
      }
      for (const entry of workout.exercises) {
        if (!isExerciseRecorded(entry)) {
          continue;
        }
        for (const muscle of this.exercise(entry.exerciseId)?.muscleGroups ?? []) {
          completed.add(muscle);
        }
      }
    }
    return completed;
  }
}
