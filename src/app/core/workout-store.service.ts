import { computed, Injectable, signal } from '@angular/core';
import { getDatabase } from './database';
import {
  Exercise,
  ExerciseCatalog,
  catalogSyncChange,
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
  legacyExercises, legacyTrainingGroups, seedExercises, seedTrainingGroups
} from './seed-data';
import { ImportedExercise } from './catalog-import';
import { essencialExercises, essencialGroups, essencialV2Exercises, essencialV2Groups, previousEssencialExercises } from './frango-essencial';
import { brasiliaWeekStart } from './weekly-streak';

const legacyExerciseIds = new Set(legacyExercises.map((exercise) => exercise.id));
export const defaultCatalogId = 'catalog-bora-frango';
export const essencialCatalogId = 'catalog-frango-essencial';

function createId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function selectableGroups(groups: TrainingGroup[], exercises: Exercise[]): TrainingGroup[] {
  const customizedGroupIds = new Set(
    exercises.filter((exercise) => exercise.custom)
      .flatMap((exercise) => exercise.trainingGroupIds ?? [])
  );
  return groups.filter((group) => {
    const original = legacyTrainingGroups.find((candidate) => candidate.id === group.id);
    return !original || group.custom || customizedGroupIds.has(group.id) ||
      group.name !== original.name ||
      group.regions.length !== original.regions.length ||
      group.regions.some((region, index) => region !== original.regions[index]);
  });
}

@Injectable({ providedIn: 'root' })
export class WorkoutStore {
  readonly ready = signal(false);
  readonly revision = signal(0);
  readonly gyms = signal<Gym[]>([]);
  readonly selectableGyms = computed(() => this.gyms().filter((gym) =>
    gym.id !== 'my-gym' || (gym.name !== 'Minha academia' && gym.name !== 'My Gym')
  ));
  readonly trainingGroups = signal<TrainingGroup[]>([]);
  readonly exercises = signal<Exercise[]>([]);
  readonly catalogs = signal<ExerciseCatalog[]>([]);
  readonly workouts = signal<Workout[]>([]);
  readonly selectableTrainingGroups = computed(() => selectableGroups(this.trainingGroups(), this.exercises()));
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

    const { essencialAnimations } = await import('./frango-essencial-animations');
    const db = await getDatabase();
    const transaction = db.transaction(['exercises', 'trainingGroups', 'catalogs', 'gyms', 'metadata'], 'readwrite');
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
    if (!await transaction.objectStore('catalogs').get(defaultCatalogId)) {
      const exercises = await transaction.objectStore('exercises').getAll();
      const groups = await transaction.objectStore('trainingGroups').getAll();
      const gyms = await transaction.objectStore('gyms').getAll();
      const groupIds = new Set(selectableGroups(groups, exercises).map(group => group.id));
      await transaction.objectStore('catalogs').put({
        id: defaultCatalogId,
        name: 'Bora Frango!',
        gymNames: gyms.filter(gym => gym.id !== 'my-gym' || !['Minha academia', 'My Gym'].includes(gym.name))
          .map(gym => gym.name),
        exerciseIds: exercises.filter(exercise => !legacyExerciseIds.has(exercise.id) || exercise.custom ||
          exercise.trainingGroupIds?.some(id => groupIds.has(id))).map(exercise => exercise.id),
        order: 0,
        createdAt: new Date().toISOString()
      });
    }
    if (!await transaction.objectStore('metadata').get('frango-essencial-seeded')) {
      for (const exercise of essencialExercises) {
        if (!await transaction.objectStore('exercises').get(exercise.id)) {
          const imageDataUrl = essencialAnimations[exercise.id];
          await transaction.objectStore('exercises').put(imageDataUrl ? { ...exercise, imageDataUrl } : exercise);
        }
      }
      for (const group of essencialGroups) {
        if (!await transaction.objectStore('trainingGroups').get(group.id)) {
          await transaction.objectStore('trainingGroups').put(group);
        }
      }
      if (!await transaction.objectStore('catalogs').get(essencialCatalogId)) {
        await transaction.objectStore('catalogs').put({
          id: essencialCatalogId, name: 'Frango Essencial', gymNames: [],
          exerciseIds: essencialExercises.map(exercise => exercise.id),
          order: 1, createdAt: '2025-01-01T00:00:00.000Z'
        });
      }
      await transaction.objectStore('metadata').put({ key: 'frango-essencial-seeded', pending: false });
    }
    await transaction.done;
    await this.migrateEssentialAnimations('frango-essencial-animations-v2');
    await this.migrateEssentialGroups('frango-essencial-groups-v2');
    await this.migrateEssentialV3('frango-essencial-v3');

    await this.refresh();
    this.ready.set(true);
  }

  async migrateEssentialGif(marker: string): Promise<void> {
    const { essencialBenchGif } = await import('./frango-essencial-bench-gif');
    await this.migrateEssentialImages(marker, { 'frango-essencial-exercise-5': essencialBenchGif });
  }

  async migrateEssentialAnimations(marker: string): Promise<void> {
    const [{ essencialAnimations }, { essencialOpenAnimations }] = await Promise.all([
      import('./frango-essencial-animations'), import('./frango-essencial-open-animations')
    ]);
    await this.migrateEssentialImages(marker, essencialAnimations, essencialOpenAnimations);
  }

  async migrateEssentialGroups(marker: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups', 'workouts', 'syncQueue', 'metadata'], 'readwrite');
    if (await tx.objectStore('metadata').get(marker)) {
      await tx.done;
      return;
    }
    const catalog = await tx.objectStore('catalogs').get(essencialCatalogId);
    if (!catalog) {
      await tx.done;
      return;
    }
    const workouts = await tx.objectStore('workouts').getAll();
    if (workouts.some(workout => workout.status === 'active' && workout.catalogId === essencialCatalogId &&
      workout.trainingGroupIds?.some(id => id === 'frango-essencial-group-4' || id === 'frango-essencial-group-5'))) {
      await tx.done;
      return;
    }
    const updates = new Map<string, { before: Exercise; after: Exercise }>();
    let pendingEdits = false;
    for (const [index, original] of previousEssencialExercises.entries()) {
      const desired = essencialV2Exercises[index];
      if (original.trainingGroupIds?.[0] === desired.trainingGroupIds?.[0] ||
          !catalog.exerciseIds.includes(original.id)) continue;
      const current = await tx.objectStore('exercises').get(original.id);
      if (!current || JSON.stringify(current.trainingGroupIds) !== JSON.stringify(original.trainingGroupIds) ||
          JSON.stringify(current.targetRegions) !== JSON.stringify(original.targetRegions)) continue;
      const oldGroupId = original.trainingGroupIds![0];
      const oldGroup = await tx.objectStore('trainingGroups').get(oldGroupId);
      const oldName = oldGroupId === 'frango-essencial-group-4' ? 'Braços' : 'Pernas';
      const oldRegions = [...new Set(previousEssencialExercises.filter(item =>
        item.trainingGroupIds?.includes(oldGroupId)).flatMap(item => item.targetRegions ?? []))];
      if (!oldGroup || oldGroup.name !== oldName || JSON.stringify(oldGroup.regions) !== JSON.stringify(oldRegions)) continue;
      if (await tx.objectStore('syncQueue').get(`training-group:${oldGroupId}`)) {
        pendingEdits = true;
        continue;
      }
      if (await tx.objectStore('syncQueue').get(`exercise:${current.id}`)) {
        pendingEdits = true;
        continue;
      }
      const group = essencialV2Groups.find(item => item.id === desired.trainingGroupIds?.[0])!;
      const existing = await tx.objectStore('trainingGroups').get(group.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(group)) continue;
      updates.set(current.id, { before: current, after: { ...current, trainingGroupIds: desired.trainingGroupIds } });
    }
    if (updates.size) {
      const needed = new Set([...updates.values()].flatMap(update => update.after.trainingGroupIds ?? []));
      for (const group of essencialV2Groups.filter(item => needed.has(item.id))) {
        if (!await tx.objectStore('trainingGroups').get(group.id)) {
          await tx.objectStore('trainingGroups').put(group);
        }
        if (!await tx.objectStore('syncQueue').get(`training-group:${group.id}`)) {
          await tx.objectStore('syncQueue').put({
            id: `training-group:${group.id}`, type: 'training-group', entityId: group.id,
            createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(),
            essentialGroupCreate: true
          });
        }
      }
      for (const workout of workouts) {
        let changed = false;
        const exercises = workout.exercises.map(entry => {
          const current = updates.get(entry.exerciseId)?.before;
          if (!current || entry.exerciseSnapshot) return entry;
          changed = true;
          return { ...entry, exerciseSnapshot: structuredClone(current) };
        });
        if (changed) {
          await tx.objectStore('workouts').put({ ...workout, exercises });
          await tx.objectStore('syncQueue').put({
            id: `workout:${workout.id}`, type: 'workout', entityId: workout.id,
            createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID()
          });
        }
      }
      for (const { before, after } of updates.values()) {
        await tx.objectStore('exercises').put(after);
        await tx.objectStore('syncQueue').put({
          id: `exercise:${before.id}`, type: 'exercise', entityId: before.id,
          createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(), previousExercise: before
        });
      }
    }
    if (!pendingEdits) await tx.objectStore('metadata').put({ key: marker, pending: false });
    await tx.done;
  }

  async migrateEssentialV3(marker: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups', 'workouts', 'syncQueue', 'metadata'], 'readwrite');
    const metadata = tx.objectStore('metadata');
    const catalogStore = tx.objectStore('catalogs');
    const exercises = tx.objectStore('exercises');
    const groups = tx.objectStore('trainingGroups');
    const queue = tx.objectStore('syncQueue');
    if (await metadata.get(marker)) {
      await tx.done;
      return;
    }
    const catalog = await catalogStore.get(essencialCatalogId);
    if (!catalog) {
      await tx.done;
      return;
    }
    const workouts = await tx.objectStore('workouts').getAll();
    if (workouts.some(workout => workout.status === 'active' && workout.catalogId === catalog.id) ||
        await queue.get(`catalog:${catalog.id}`)) {
      await tx.done;
      return;
    }
    for (const original of essencialV2Exercises) {
      if (catalog.exerciseIds.includes(original.id) && await queue.get(`exercise:${original.id}`)) {
        await tx.done;
        return;
      }
    }
    for (const group of essencialV2Groups) {
      if (await queue.get(`training-group:${group.id}`)) {
        await tx.done;
        return;
      }
    }
    const updates = new Map<string, Exercise>();
    for (const [index, original] of essencialV2Exercises.entries()) {
      if (!catalog.exerciseIds.includes(original.id)) continue;
      const current = await exercises.get(original.id);
      const oldGroup = await groups.get(original.trainingGroupIds![0]);
      const expectedGroup = essencialV2Groups.find(group => group.id === oldGroup?.id);
      if (!current || !expectedGroup || JSON.stringify(oldGroup) !== JSON.stringify(expectedGroup) ||
          JSON.stringify(current.trainingGroupIds) !== JSON.stringify(original.trainingGroupIds) ||
          JSON.stringify(current.targetRegions) !== JSON.stringify(original.targetRegions)) continue;
      updates.set(current.id, current);
    }
    const additions = essencialExercises.slice(essencialV2Exercises.length);
    const addedIds: string[] = [];
    for (const addition of additions) {
      if (catalog.exerciseIds.includes(addition.id)) continue;
      const existing = await exercises.get(addition.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(addition)) {
        await tx.done;
        throw new Error('Um novo exercício do Frango Essencial já existe com dados diferentes. Revise seus dados antes de atualizar.');
      }
      addedIds.push(addition.id);
    }
    if (updates.size || addedIds.length) {
      for (const group of essencialGroups) {
        const existing = await groups.get(group.id);
        if (existing && JSON.stringify(existing) !== JSON.stringify(group)) {
          await tx.done;
          throw new Error('Um novo grupo do Frango Essencial já existe com dados diferentes. Revise seus dados antes de atualizar.');
        }
      }
      for (const group of essencialGroups) {
        await groups.put(group);
        await queue.put({
          id: `training-group:${group.id}`, type: 'training-group', entityId: group.id,
          createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(), essentialGroupCreate: true
        });
      }
      for (const workout of workouts) {
        let changed = false;
        const entries = workout.exercises.map(entry => {
          const previous = updates.get(entry.exerciseId);
          if (!previous || entry.exerciseSnapshot) return entry;
          changed = true;
          return { ...entry, exerciseSnapshot: structuredClone(previous) };
        });
        if (changed) {
          await tx.objectStore('workouts').put({ ...workout, exercises: entries });
          await queue.put({
            id: `workout:${workout.id}`, type: 'workout', entityId: workout.id,
            createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID()
          });
        }
      }
      for (const [index, desired] of essencialV2Exercises.entries()) {
        const current = updates.get(desired.id);
        if (!current) continue;
        const next = essencialExercises[index];
        await exercises.put({ ...current, trainingGroupIds: next.trainingGroupIds, targetRegions: next.targetRegions });
        await queue.put({
          id: `exercise:${current.id}`, type: 'exercise', entityId: current.id,
          createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(), previousExercise: current
        });
      }
      for (const addition of additions.filter(item => addedIds.includes(item.id))) {
        await exercises.put(addition);
        await queue.put({
          id: `exercise:${addition.id}`, type: 'exercise', entityId: addition.id,
          createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(), previousExercise: null
        });
      }
      if (addedIds.length) {
        const updated = { ...catalog, exerciseIds: [...catalog.exerciseIds, ...addedIds] };
        await catalogStore.put(updated);
        await queue.put(catalogSyncChange(updated, catalog));
      }
    }
    await metadata.put({ key: marker, pending: false });
    await tx.done;
  }

  private async migrateEssentialImages(
    marker: string, images: Record<string, string>, previousImages: Record<string, string> = {}
  ): Promise<void> {
    const db = await getDatabase();
    const transaction = db.transaction(['exercises', 'catalogs', 'metadata', 'workouts', 'syncQueue'], 'readwrite');
    if (!await transaction.objectStore('metadata').get(marker)) {
      const catalog = await transaction.objectStore('catalogs').get(essencialCatalogId);
      const comparable = (exercise: Exercise) =>
        JSON.stringify(Object.entries(exercise).sort(([a], [b]) => a.localeCompare(b)));
      const updates = new Map<string, Exercise>();
      for (const [index, original] of essencialExercises.entries()) {
        const image = images[original.id];
        if (!image || !catalog?.exerciseIds.includes(original.id)) continue;
        const current = await transaction.objectStore('exercises').get(original.id);
        const pending = await transaction.objectStore('syncQueue').get(`exercise:${original.id}`);
        if (!current || pending || current.imageDataUrl === image) continue;
        const { imageDataUrl, ...details } = current;
        const unchangedImage = !Object.prototype.hasOwnProperty.call(current, 'imageDataUrl') ||
          (!!imageDataUrl && imageDataUrl === previousImages[current.id]);
        if (unchangedImage && (comparable(details) === comparable(original) ||
            (essencialV2Exercises[index] && comparable(details) === comparable(essencialV2Exercises[index])) ||
            (previousEssencialExercises[index] && comparable(details) === comparable(previousEssencialExercises[index])))) {
          updates.set(current.id, current);
        }
      }
      if (updates.size) {
        for (const workout of await transaction.objectStore('workouts').getAll()) {
          let changed = false;
          const exercises = workout.exercises.map(entry => {
            const current = updates.get(entry.exerciseId);
            if (!current || entry.exerciseSnapshot) return entry;
            changed = true;
            return { ...entry, exerciseSnapshot: structuredClone(current) };
          });
          if (changed) {
            await transaction.objectStore('workouts').put({ ...workout, exercises });
            await transaction.objectStore('syncQueue').put({
              id: `workout:${workout.id}`, type: 'workout', entityId: workout.id,
              createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID()
            });
          }
        }
        for (const current of updates.values()) {
          await transaction.objectStore('exercises').put({ ...current, imageDataUrl: images[current.id] });
          await transaction.objectStore('syncQueue').put({
            id: `exercise:${current.id}`, type: 'exercise', entityId: current.id,
            createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(), previousExercise: current
          });
        }
      }
      await transaction.objectStore('metadata').put({ key: marker, pending: false });
    }
    await transaction.done;
  }

  async refresh(): Promise<void> {
    const db = await getDatabase();
    const [gyms, trainingGroups, exercises, workouts, catalogs] = await Promise.all([
      db.getAll('gyms'),
      db.getAll('trainingGroups'),
      db.getAll('exercises'),
      db.getAll('workouts'),
      db.getAll('catalogs')
    ]);
    this.gyms.set(gyms.sort((a, b) => a.name.localeCompare(b.name)));
    this.trainingGroups.set(
      trainingGroups.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    );
    this.exercises.set(exercises.sort((a, b) => a.name.localeCompare(b.name)));
    this.catalogs.set(catalogs.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pt-BR')));
    this.workouts.set(workouts.sort((a, b) => b.startedAt.localeCompare(a.startedAt)));
  }

  async snapshotLegacyWorkouts(): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(['exercises', 'workouts', 'syncQueue'], 'readwrite');
    const exercises = new Map((await tx.objectStore('exercises').getAll()).map(exercise => [exercise.id, exercise]));
    const updates: Workout[] = [];
    for (const workout of await tx.objectStore('workouts').getAll()) {
      let changed = false;
      const entries = workout.exercises.map(entry => {
        if (entry.exerciseSnapshot) return entry;
        const exercise = exercises.get(entry.exerciseId);
        if (!exercise) throw new Error('Um treino antigo usa um exercício que não está disponível. Sincronização interrompida para proteger o histórico.');
        changed = true;
        return { ...entry, exerciseSnapshot: structuredClone(exercise) };
      });
      if (changed) updates.push({ ...workout, exercises: entries });
    }
    for (const workout of updates) {
      await tx.objectStore('workouts').put(workout);
      await tx.objectStore('syncQueue').put({
        id: `workout:${workout.id}`, type: 'workout', entityId: workout.id,
        createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID()
      });
    }
    await tx.done;
  }

  async legacyCatalogBeforeSync(): Promise<ExerciseCatalog | undefined> {
    const db = await getDatabase();
    const tx = db.transaction(['metadata', 'catalogs'], 'readwrite');
    const marker = await tx.objectStore('metadata').get('legacy-catalog-migration');
    if (!marker?.pending) {
      await tx.done;
      return undefined;
    }
    const catalog = marker.catalog ?? await tx.objectStore('catalogs').get(defaultCatalogId);
    if (!catalog) {
      await tx.done;
      throw new Error('O catálogo original não foi encontrado para a migração.');
    }
    if (!marker.catalog) await tx.objectStore('metadata').put({ ...marker, catalog });
    await tx.done;
    return catalog;
  }

  async migrateLegacyCatalog(previous: ExerciseCatalog | undefined, remoteHasDefault: boolean): Promise<void> {
    if (!previous && remoteHasDefault) return;
    await this.refresh();
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'metadata', 'syncQueue'], 'readwrite');
    const current = await tx.objectStore('catalogs').get(defaultCatalogId) ?? previous;
    if (!current) {
      await tx.done;
      throw new Error('O catálogo original não foi encontrado para a migração.');
    }
    const claimed = new Set(this.catalogs().filter(catalog => catalog.id !== defaultCatalogId)
      .flatMap(catalog => catalog.exerciseIds));
    const remoteLegacy = remoteHasDefault ? [] : this.selectableExercises()
      .filter(exercise => !claimed.has(exercise.id)).map(exercise => exercise.id);
    const exerciseIds = [...new Set([...current.exerciseIds, ...(previous?.exerciseIds ?? []), ...remoteLegacy])];
    const gymNames = [...new Set([
      ...current.gymNames, ...(previous?.gymNames ?? []),
      ...(remoteHasDefault ? [] : this.selectableGyms().map(gym => gym.name))
    ])];
    const updated = { ...current, exerciseIds, gymNames };
    if (JSON.stringify(updated) !== JSON.stringify(current) || !remoteHasDefault) {
      await tx.objectStore('catalogs').put(updated);
      const pending = await tx.objectStore('syncQueue').get(`catalog:${current.id}`);
      await tx.objectStore('syncQueue').put(catalogSyncChange(updated, current, pending));
    }
    await tx.objectStore('metadata').delete('legacy-catalog-migration');
    await tx.done;
  }

  gymName(gymId: string): string {
    return this.gyms().find((gym) => gym.id === gymId)?.name ?? 'Academia não identificada';
  }

  workoutLocation(workout: Workout): string {
    return workout.catalogName || this.gymName(workout.gymId);
  }

  exercisesForWorkout(workout: Workout): Exercise[] {
    if (!workout.catalogId) return this.exercises();
    const catalog = this.catalogs().find(item => item.id === workout.catalogId);
    if (!catalog) return [];
    const ids = new Set(catalog.exerciseIds);
    return this.exercises().filter(exercise => ids.has(exercise.id));
  }

  exerciseName(exerciseId: string): string {
    return this.exercises().find((exercise) => exercise.id === exerciseId)?.name ?? 'Exercício';
  }

  exercise(exerciseId: string): Exercise | undefined {
    return this.exercises().find((exercise) => exercise.id === exerciseId);
  }

  workoutExercise(entry: WorkoutExercise): Exercise | undefined {
    return entry.exerciseSnapshot ?? this.exercise(entry.exerciseId);
  }

  workoutExerciseName(entry: WorkoutExercise): string {
    return this.workoutExercise(entry)?.name ?? 'Exercício';
  }

  trainingGroup(groupId: string): TrainingGroup | undefined {
    return this.trainingGroups().find((group) => group.id === groupId);
  }

  private requiredRegions(group: TrainingGroup, exercises: Exercise[], optional: Set<string>): string[] {
    const groupExercises = exercises.filter(exercise => exercise.trainingGroupIds?.includes(group.id));
    if (groupExercises.length && groupExercises.every(exercise => optional.has(exercise.id))) return [];
    return group.regions.filter(region => {
      const candidates = groupExercises.filter(exercise => exercise.targetRegions?.includes(region));
      return !candidates.length || candidates.some(exercise => !optional.has(exercise.id));
    });
  }

  missingWorkoutRegions(workout: Workout): { group: TrainingGroup; regions: string[] }[] {
    const exercises = this.exercisesForWorkout(workout);
    const optional = new Set(this.catalogs().find(item => item.id === workout.catalogId)?.optionalExerciseIds ?? []);
    return (workout.trainingGroupIds ?? [])
      .map((id) => this.trainingGroup(id))
      .filter((group): group is TrainingGroup => !!group)
      .map((group) => {
        const trained = new Set(workout.exercises.filter(isExerciseRecorded).flatMap((entry) => {
          const exercise = this.workoutExercise(entry);
          return exercise?.trainingGroupIds?.includes(group.id) ? exercise.targetRegions ?? [] : [];
        }));
        return { group, regions: this.requiredRegions(group, exercises, optional).filter(region => !trained.has(region)) };
      })
      .filter((item) => item.regions.length > 0);
  }

  nextWorkoutExercise(workout: Workout): {
    exercise?: Exercise;
    group: TrainingGroup;
    regions: string[];
    nextGroup: boolean;
    optional?: boolean;
  } | undefined {
    const missing = this.missingWorkoutRegions(workout);
    const lastRecorded = [...workout.exercises].reverse().find(isExerciseRecorded);
    const currentGroups = new Set(lastRecorded ? this.workoutExercise(lastRecorded)?.trainingGroupIds ?? [] : []);
    missing.sort((a, b) => Number(currentGroups.has(b.group.id)) - Number(currentGroups.has(a.group.id)));
    const used = new Set(workout.exercises.map((entry) => entry.exerciseId));
    const optional = new Set(this.catalogs().find(item => item.id === workout.catalogId)?.optionalExerciseIds ?? []);
    const candidates = this.exercisesForWorkout(workout);
    if (missing.length) {
      for (const item of missing) {
        const exercise = candidates.find((candidate) =>
          !used.has(candidate.id) && !optional.has(candidate.id) &&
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
    const extra = candidates.find(candidate => optional.has(candidate.id) && !used.has(candidate.id) &&
      candidate.trainingGroupIds?.some(id => selected.has(id)));
    if (extra) {
      const group = extra.trainingGroupIds?.map(id => this.trainingGroup(id))
        .find(item => item && selected.has(item.id));
      if (group) return { group, regions: extra.targetRegions ?? [], exercise: extra, nextGroup: false, optional: true };
    }
    const suggested = this.nextTrainingRecommendation(undefined, workout.catalogId).group;
    const groups = this.selectableTrainingGroups().filter((group) => !selected.has(group.id));
    if (suggested && !selected.has(suggested.id)) {
      groups.sort((a, b) => Number(b.id === suggested.id) - Number(a.id === suggested.id));
    }
    for (const group of groups) {
      const exercise = candidates.find((candidate) =>
        !used.has(candidate.id) && !optional.has(candidate.id) && candidate.trainingGroupIds?.includes(group.id) &&
        candidate.targetRegions?.some((region) => group.regions.includes(region))
      );
      if (exercise) {
        return { group, regions: group.regions, exercise, nextGroup: true };
      }
    }
    for (const group of groups) {
      const exercise = candidates.find(candidate => optional.has(candidate.id) && !used.has(candidate.id) &&
        candidate.trainingGroupIds?.includes(group.id));
      if (exercise) return { group, regions: exercise.targetRegions ?? [], exercise, nextGroup: true, optional: true };
    }
    return undefined;
  }

  async addGym(name: string): Promise<Gym> {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new Error('Informe o nome da academia.');
    }
    const gym: Gym = {
      id: createId('gym'),
      name: trimmedName,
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
      attempts: 0, changeId: crypto.randomUUID()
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
    equipmentCategory?: Exercise['equipmentCategory'],
    catalogId = defaultCatalogId,
    imageDataUrl?: string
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
      imageDataUrl,
      custom: true
    };
    const db = await getDatabase();
    const transaction = db.transaction(['exercises', 'catalogs', 'syncQueue'], 'readwrite');
    const catalog = await transaction.objectStore('catalogs').get(catalogId);
    if (!catalog) {
      await transaction.done;
      throw new Error('Catálogo não encontrado.');
    }
    if (catalog.followedShareId) {
      await transaction.done;
      throw new Error('Este catálogo é acompanhado e não pode ser editado.');
    }
    if (catalog.id === essencialCatalogId) {
      await transaction.done;
      throw new Error('Personalize uma cópia do Frango Essencial para adicionar exercícios.');
    }
    await transaction.objectStore('exercises').put(exercise);
    const updatedCatalog = { ...catalog, exerciseIds: [...catalog.exerciseIds, exercise.id] };
    await transaction.objectStore('catalogs').put(updatedCatalog);
    await transaction.objectStore('syncQueue').put({
      id: `exercise:${exercise.id}`,
      type: 'exercise',
      entityId: exercise.id,
      createdAt: new Date().toISOString(),
      attempts: 0, changeId: crypto.randomUUID(), previousExercise: null
    });
    const pending = await transaction.objectStore('syncQueue').get(`catalog:${catalog.id}`);
    await transaction.objectStore('syncQueue').put(catalogSyncChange(updatedCatalog, catalog, pending));
    await transaction.done;
    this.exercises.update((items) =>
      [...items, exercise].sort((a, b) => a.name.localeCompare(b.name))
    );
    this.catalogs.update(items => items.map(item => item.id === catalog.id ? updatedCatalog : item));
    this.revision.update((value) => value + 1);
    return exercise;
  }

  async saveCatalog(catalog: ExerciseCatalog): Promise<void> {
    if (!catalog.name.trim()) throw new Error('Informe o nome do catálogo.');
    if (catalog.optionalExerciseIds &&
        (new Set(catalog.optionalExerciseIds).size !== catalog.optionalExerciseIds.length ||
         catalog.optionalExerciseIds.some(id => !catalog.exerciseIds.includes(id)))) {
      throw new Error('Os exercícios opcionais devem pertencer ao catálogo.');
    }
    const updated = {
      ...catalog,
      name: catalog.name.trim(),
      gymNames: catalog.gymNames.map(name => name.trim()).filter(Boolean)
    };
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'syncQueue'], 'readwrite');
    const previous = await tx.objectStore('catalogs').get(updated.id);
    if (previous?.id === essencialCatalogId && (
      updated.name !== previous.name ||
      JSON.stringify(updated.gymNames) !== JSON.stringify(previous.gymNames) ||
      JSON.stringify(updated.exerciseIds) !== JSON.stringify(previous.exerciseIds) ||
      JSON.stringify(updated.optionalExerciseIds ?? []) !== JSON.stringify(previous.optionalExerciseIds ?? [])
    )) {
      await tx.done;
      throw new Error('Personalize uma cópia do Frango Essencial para alterar o catálogo.');
    }
    if (previous?.followedShareId && (
      updated.name !== previous.name ||
      JSON.stringify(updated.gymNames) !== JSON.stringify(previous.gymNames) ||
      JSON.stringify(updated.exerciseIds) !== JSON.stringify(previous.exerciseIds) ||
      JSON.stringify(updated.optionalExerciseIds ?? []) !== JSON.stringify(previous.optionalExerciseIds ?? []) ||
      updated.followedShareId !== previous.followedShareId
    )) {
      await tx.done;
      throw new Error('Este catálogo é acompanhado e não pode ser editado.');
    }
    await tx.objectStore('catalogs').put(updated);
    const pending = await tx.objectStore('syncQueue').get(`catalog:${updated.id}`);
    await tx.objectStore('syncQueue').put(catalogSyncChange(updated, previous ?? null, pending));
    await tx.done;
    this.catalogs.update(items =>
      [...items.filter(item => item.id !== updated.id), updated]
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pt-BR'))
    );
    this.revision.update(value => value + 1);
  }

  async createCatalog(name: string, gymNames: string[]): Promise<ExerciseCatalog> {
    const catalog: ExerciseCatalog = {
      id: createId('catalog'),
      name,
      gymNames,
      exerciseIds: [],
      order: this.catalogs().length,
      createdAt: new Date().toISOString()
    };
    await this.saveCatalog(catalog);
    return catalog;
  }

  async saveExercise(exercise: Exercise, catalogPreference?: { catalogId: string; optional: boolean }): Promise<void> {
    const name = exercise.name.trim();
    if (!name) throw new Error('Informe o nome do exercício.');
    if (essencialExercises.some(item => item.id === exercise.id)) {
      throw new Error('Personalize uma cópia do Frango Essencial para editar este exercício.');
    }
    const db = await getDatabase();
    const tx = db.transaction(['exercises', 'workouts', 'catalogs', 'syncQueue'], 'readwrite');
    const previous = await tx.objectStore('exercises').get(exercise.id);
    if (!previous) {
      await tx.done;
      throw new Error('Exercício não encontrado.');
    }
    if (previous.followedShareId) {
      await tx.done;
      throw new Error('Este exercício pertence a um catálogo acompanhado.');
    }
    const catalog = catalogPreference ? await tx.objectStore('catalogs').get(catalogPreference.catalogId) : undefined;
    if (catalog?.id === essencialCatalogId) {
      await tx.done;
      throw new Error('Personalize uma cópia do Frango Essencial para editar exercícios.');
    }
    if (catalogPreference && (!catalog || catalog.followedShareId || !catalog.exerciseIds.includes(exercise.id))) {
      await tx.done;
      throw new Error('Este exercício não pertence a um catálogo editável.');
    }
    const pendingExercise = await tx.objectStore('syncQueue').get(`exercise:${exercise.id}`);

    for (const workout of await tx.objectStore('workouts').getAll()) {
      let changed = false;
      const entries = workout.exercises.map(entry => {
        if (entry.exerciseId !== previous.id || entry.exerciseSnapshot) return entry;
        changed = true;
        return { ...entry, exerciseSnapshot: structuredClone(previous) };
      });
      if (changed) {
        await tx.objectStore('workouts').put({ ...workout, exercises: entries });
        const key = `workout:${workout.id}`;
        await tx.objectStore('syncQueue').put({
          id: key, type: 'workout', entityId: workout.id,
          createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID()
        });
      }
    }

    await tx.objectStore('exercises').put({ ...exercise, name });
    await tx.objectStore('syncQueue').put({
      id: `exercise:${exercise.id}`, type: 'exercise', entityId: exercise.id,
      createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(),
      previousExercise: pendingExercise ? pendingExercise.previousExercise : previous
    });
    if (catalog && catalogPreference && (catalog.optionalExerciseIds?.includes(exercise.id) ?? false) !== catalogPreference.optional) {
      const optional = new Set(catalog.optionalExerciseIds ?? []);
      if (catalogPreference.optional) optional.add(exercise.id); else optional.delete(exercise.id);
      const { optionalExerciseIds: _, ...rest } = catalog;
      const updated = optional.size ? { ...rest, optionalExerciseIds: [...optional] } : rest;
      await tx.objectStore('catalogs').put(updated);
      const pending = await tx.objectStore('syncQueue').get(`catalog:${catalog.id}`);
      await tx.objectStore('syncQueue').put(catalogSyncChange(updated, catalog, pending));
    }
    await tx.done;
    await this.refresh();
    this.revision.update(value => value + 1);
  }

  async duplicateCatalog(catalog: ExerciseCatalog, name: string, gymNames: string[]): Promise<ExerciseCatalog> {
    if (!name.trim()) throw new Error('Informe o nome do catálogo.');
    if (catalog.followedShareId) throw new Error('Catálogos acompanhados são somente leitura e não podem ser copiados.');
    const originals = catalog.exerciseIds.map(id => this.exercise(id)).filter((item): item is Exercise => !!item);
    if (originals.length !== catalog.exerciseIds.length) {
      throw new Error('Não foi possível encontrar todos os exercícios do catálogo.');
    }
    if (originals.some(exercise => exercise.followedShareId)) {
      throw new Error('Exercícios de catálogos acompanhados não podem ser copiados.');
    }
    const groupIds = new Set(originals.flatMap(item => item.trainingGroupIds ?? []));
    const originalGroups = [...groupIds].map(id => this.trainingGroup(id));
    if (originalGroups.some(group => !group)) throw new Error('Não foi possível encontrar todos os grupos do catálogo.');
    const groups = originalGroups.map(group => {
      const { followedShareId: _, ...original } = structuredClone(group!);
      return { ...original, id: createId('training-group'), custom: true };
    });
    const groupMap = new Map([...groupIds].map((id, index) => [id, groups[index].id]));
    const copies = originals.map(item => {
      const { followedShareId: _, ...original } = structuredClone(item);
      return {
        ...original, id: createId('exercise'), custom: true,
        trainingGroupIds: item.trainingGroupIds?.map(id => groupMap.get(id)!)
      };
    });

    const result: ExerciseCatalog = {
      id: createId('catalog'), name: name.trim(), gymNames: gymNames.map(item => item.trim()).filter(Boolean),
      exerciseIds: copies.map(item => item.id), order: this.catalogs().length, createdAt: new Date().toISOString()
    };
    if (catalog.optionalExerciseIds?.length) {
      const optional = new Set(catalog.optionalExerciseIds);
      result.optionalExerciseIds = originals.flatMap((item, index) => optional.has(item.id) ? [copies[index].id] : []);
    }
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups', 'syncQueue'], 'readwrite');
    for (const group of groups) {
      await tx.objectStore('trainingGroups').put(group);
      await tx.objectStore('syncQueue').put({
        id: `training-group:${group.id}`, type: 'training-group', entityId: group.id,
        createdAt: result.createdAt, attempts: 0, changeId: crypto.randomUUID()
      });
    }
    for (const copy of copies) {
      await tx.objectStore('exercises').put(copy);
      await tx.objectStore('syncQueue').put({
        id: `exercise:${copy.id}`, type: 'exercise', entityId: copy.id,
        createdAt: result.createdAt, attempts: 0, changeId: crypto.randomUUID(), previousExercise: null
      });
    }
    await tx.objectStore('catalogs').put(result);
    await tx.objectStore('syncQueue').put(catalogSyncChange(result, null));
    await tx.done;
    await this.refresh();
    this.revision.update(value => value + 1);
    return result;
  }

  async importCatalog(name: string, gymNames: string[], rows: ImportedExercise[]): Promise<ExerciseCatalog> {
    if (!name.trim() || !rows.length) throw new Error('Informe o nome e selecione pelo menos um exercício.');
    const groups = [...new Map(rows.flatMap(row => row.importGroup ? [[row.importGroup.id, row.importGroup] as const] : [])).values()]
      .map(group => ({
        ...group,
        regions: group.regions.filter(region => rows.some(row =>
          row.trainingGroupIds?.includes(group.id) && row.targetRegions?.includes(region)))
      }));
    const exercises: Exercise[] = rows.map(({ importGroup, ...row }) => ({ ...row, id: createId('exercise') }));
    const catalog: ExerciseCatalog = {
      id: createId('catalog'), name: name.trim(), gymNames: gymNames.map(item => item.trim()).filter(Boolean),
      exerciseIds: exercises.map(item => item.id), order: this.catalogs().length, createdAt: new Date().toISOString()
    };
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups', 'syncQueue'], 'readwrite');
    for (const group of groups) {
      if (await tx.objectStore('trainingGroups').get(group.id)) {
        await tx.done;
        throw new Error('O grupo importado já existe. Importe a planilha novamente.');
      }
    }
    for (const group of groups) {
      await tx.objectStore('trainingGroups').put(group);
      await tx.objectStore('syncQueue').put({
        id: `training-group:${group.id}`, type: 'training-group', entityId: group.id,
        createdAt: catalog.createdAt, attempts: 0, changeId: crypto.randomUUID()
      });
    }
    for (const exercise of exercises) {
      await tx.objectStore('exercises').put(exercise);
      await tx.objectStore('syncQueue').put({
        id: `exercise:${exercise.id}`, type: 'exercise', entityId: exercise.id,
        createdAt: catalog.createdAt, attempts: 0, changeId: crypto.randomUUID(), previousExercise: null
      });
    }
    await tx.objectStore('catalogs').put(catalog);
    await tx.objectStore('syncQueue').put(catalogSyncChange(catalog, null));
    await tx.done;
    await this.refresh();
    this.revision.update(value => value + 1);
    return catalog;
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
    if (essencialGroups.some(item => item.id === group.id)) {
      throw new Error('Personalize uma cópia do Frango Essencial para editar seus grupos.');
    }
    const db = await getDatabase();
    const transaction = db.transaction(
      ['trainingGroups', 'exercises', 'workouts', 'syncQueue'],
      'readwrite'
    );
    const existing = await transaction.objectStore('trainingGroups').get(group.id);
    if (existing?.followedShareId) {
      await transaction.done;
      throw new Error('Este grupo pertence a um catálogo acompanhado.');
    }
    const renamedRegions = new Map<string, string>();
    existing?.regions.forEach((region, index) => {
      if (group.regions[index] && group.regions[index] !== region) {
        renamedRegions.set(region, group.regions[index]);
      }
    });
    await transaction.objectStore('trainingGroups').put(group);
    if (renamedRegions.size) {
      const changedExercises = new Map<string, Exercise>();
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
        if (updatedExercise.targetRegions.every((region, index) => region === exercise.targetRegions![index])) {
          continue;
        }
        changedExercises.set(exercise.id, exercise);
        await transaction.objectStore('exercises').put(updatedExercise);
        const pending = await transaction.objectStore('syncQueue').get(`exercise:${updatedExercise.id}`);
        await transaction.objectStore('syncQueue').put({
          id: `exercise:${updatedExercise.id}`,
          type: 'exercise',
          entityId: updatedExercise.id,
          createdAt: new Date().toISOString(),
          attempts: 0, changeId: crypto.randomUUID(),
          previousExercise: pending ? pending.previousExercise : exercise
        });
      }
      for (const workout of await transaction.objectStore('workouts').getAll()) {
        let changed = false;
        const entries = workout.exercises.map(entry => {
          const previous = changedExercises.get(entry.exerciseId);
          if (!previous || entry.exerciseSnapshot) return entry;
          changed = true;
          return { ...entry, exerciseSnapshot: structuredClone(previous) };
        });
        if (changed) {
          await transaction.objectStore('workouts').put({ ...workout, exercises: entries });
          const key = `workout:${workout.id}`;
          await transaction.objectStore('syncQueue').put({
            id: key, type: 'workout', entityId: workout.id,
            createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID()
          });
        }
      }
    }
    const pendingGroup = await transaction.objectStore('syncQueue').get(`training-group:${group.id}`);
    await transaction.objectStore('syncQueue').put({
      id: `training-group:${group.id}`,
      type: 'training-group',
      entityId: group.id,
      createdAt: new Date().toISOString(),
      attempts: 0, changeId: crypto.randomUUID(), essentialGroupCreate: pendingGroup?.essentialGroupCreate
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

  async startWorkout(gymId: string, trainingGroupIds: string[], catalog?: ExerciseCatalog): Promise<Workout> {
    const now = new Date().toISOString();
    const workout: Workout = {
      id: createId('workout'),
      gymId,
      catalogId: catalog?.id,
      catalogName: catalog?.name,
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

  async startCardioWorkout(gymId: string, catalog?: ExerciseCatalog): Promise<Workout> {
    const now = new Date().toISOString();
    const workout: Workout = {
      id: createId('workout'),
      gymId,
      catalogId: catalog?.id,
      catalogName: catalog?.name,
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

  weeklyEstimatedLiftedWeight(now = new Date()): number {
    const weekStart = this.currentWeekStart(now);
    return this.completedWorkouts()
      .filter(workout => workout.kind !== 'cardio' &&
        new Date(workout.startedAt) >= weekStart && new Date(workout.startedAt) <= now)
      .flatMap(workout => workout.exercises)
      .reduce((total, entry) => {
        if (entry.seriesCount !== undefined || entry.maxWeight !== undefined) {
          return total + (isExerciseRecorded(entry) && typeof entry.seriesCount === 'number' &&
            typeof entry.maxWeight === 'number' ? entry.seriesCount * entry.maxWeight * 10 : 0);
        }
        return total + entry.sets.reduce((sum, set) =>
          sum + (set.completed && Number.isFinite(set.weight) && set.weight >= 0 ? set.weight * 10 : 0), 0);
      }, 0);
  }

  previousWeekReport(now = new Date()): string[] {
    const currentStart = this.currentWeekStart(now);
    const previousStart = new Date(currentStart);
    previousStart.setDate(previousStart.getDate() - 7);
    const previousWorkouts = this.completedWorkouts().filter((workout) => {
      const date = new Date(workout.startedAt);
      return workout.kind !== 'cardio' && date >= previousStart && date < currentStart;
    });
    const catalogId = previousWorkouts[0]?.catalogId ?? this.completedWorkouts()
      .find(workout => new Date(workout.startedAt) < currentStart)?.catalogId ?? this.catalogs()[0]?.id;
    const catalog = this.catalogs().find(item => item.id === catalogId);
    const exercises = catalog ? this.exercises().filter(item => catalog.exerciseIds.includes(item.id)) : this.exercises();
    const optional = new Set(catalog?.optionalExerciseIds ?? []);
    const trained = this.trainedGroupIds(previousWorkouts, catalog);
    return this.recommendationGroups(catalog, exercises, optional)
      .filter(group => !trained.has(group.id))
      .map((group) => group.name);
  }

  private recommendationExercise(workout: Workout, entry: WorkoutExercise, catalog?: ExerciseCatalog): Exercise | undefined {
    const historical = this.workoutExercise(entry);
    if (!historical || workout.catalogId !== essencialCatalogId || !catalog) return historical;
    const index = previousEssencialExercises.findIndex(item => item.id === entry.exerciseId);
    if (index < 0) return historical;
    const versions = [previousEssencialExercises[index], essencialV2Exercises[index], essencialExercises[index]];
    const isKnownAssignment = versions.some(version =>
      JSON.stringify(version.trainingGroupIds) === JSON.stringify(historical.trainingGroupIds) &&
      JSON.stringify(version.targetRegions) === JSON.stringify(historical.targetRegions));
    if (!isKnownAssignment) return historical;
    const personalUserId = catalog.id.match(/^catalog-frango-essencial-user-(\d+)$/)?.[1];
    const targetId = personalUserId ? `personal-essential-${personalUserId}-${entry.exerciseId}` : entry.exerciseId;
    if ((catalog.id !== essencialCatalogId && !personalUserId) || !catalog.exerciseIds.includes(targetId)) return historical;
    const current = this.exercise(targetId);
    return current ? { ...historical, id: current.id, trainingGroupIds: current.trainingGroupIds, targetRegions: current.targetRegions } : historical;
  }

  private trainedGroupIds(workouts: Workout[], catalog?: ExerciseCatalog): Set<string> {
    return new Set(workouts.flatMap(workout => workout.exercises.filter(isExerciseRecorded)
      .flatMap(entry => this.recommendationExercise(workout, entry, catalog)?.trainingGroupIds ?? [])));
  }

  private recommendationGroups(catalog: ExerciseCatalog | undefined, exercises: Exercise[], optional: Set<string>): TrainingGroup[] {
    return this.selectableTrainingGroups().filter(group => {
      const matching = exercises.filter(exercise => exercise.trainingGroupIds?.includes(group.id));
      return catalog ? matching.some(exercise => !optional.has(exercise.id)) :
        !matching.length || matching.some(exercise => !optional.has(exercise.id));
    });
  }

  weeklyFocus(now = new Date()): { group: TrainingGroup; regions: string[] }[] | null {
    const week = brasiliaWeekStart(now);
    const sessions = this.completedWorkouts().filter(workout => {
      const started = new Date(workout.startedAt);
      return Number.isFinite(started.getTime()) && started <= now && brasiliaWeekStart(started) === week;
    });
    if (!sessions.length) return null;
    const strength = sessions.filter(workout => workout.kind !== 'cardio');
    const catalogId = strength.find(workout => workout.catalogId)?.catalogId ?? this.catalogs()[0]?.id;
    const catalog = this.catalogs().find(item => item.id === catalogId);
    const exercises = catalog ? this.exercises().filter(item => catalog.exerciseIds.includes(item.id)) : this.exercises();
    const optional = new Set(catalog?.optionalExerciseIds ?? []);
    const recorded = strength.flatMap(workout => workout.exercises.filter(isExerciseRecorded)
      .map(entry => this.recommendationExercise(workout, entry, catalog)));
    return this.recommendationGroups(catalog, exercises, optional).map(group => {
      const covered = new Set(recorded.filter(exercise => exercise?.trainingGroupIds?.includes(group.id))
        .flatMap(exercise => exercise?.targetRegions ?? []));
      return { group, regions: this.requiredRegions(group, exercises, optional).filter(region => !covered.has(region)) };
    }).filter(item => item.regions.length > 0);
  }

  nextTrainingRecommendation(now = new Date(), catalogId?: string): {
    isMonday: boolean;
    group?: TrainingGroup;
    missingRegions: string[];
    reason: string;
  } {
    const weekStart = this.currentWeekStart(now);
    const currentWeek = this.completedWorkouts().filter(
      workout => workout.kind !== 'cardio' && new Date(workout.startedAt) >= weekStart &&
        new Date(workout.startedAt) <= now
    );
    const catalog = this.catalogs().find(item =>
      item.id === (catalogId ?? this.activeWorkout()?.catalogId ?? currentWeek[0]?.catalogId ?? this.catalogs()[0]?.id));
    const exercises = catalog ? this.exercises().filter(exercise => catalog.exerciseIds.includes(exercise.id)) : this.exercises();
    const optional = new Set(catalog?.optionalExerciseIds ?? []);
    const groups = this.recommendationGroups(catalog, exercises, optional);
    const trainedGroupIds = this.trainedGroupIds(currentWeek, catalog);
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
      .map(id => groups.find(candidate => candidate.id === id))
      .find((candidate) => candidate && !trainedGroupIds.has(candidate.id));
    const group = suggestedUntrained ?? groups.find(candidate => !trainedGroupIds.has(candidate.id));
    if (group) {
      return { isMonday: now.getDay() === 1, group,
        missingRegions: this.requiredRegions(group, exercises, optional),
        reason: 'Esse grupo ainda não foi treinado nesta semana' };
    }
    const recorded = currentWeek.flatMap(workout => workout.exercises.filter(isExerciseRecorded)
      .map(entry => ({ entry, exercise: this.recommendationExercise(workout, entry, catalog) })));
    for (const trainedGroup of groups) {
      const covered = new Set(recorded.flatMap(({ exercise }) => {
        return exercise?.trainingGroupIds?.includes(trainedGroup.id) ? exercise.targetRegions ?? [] : [];
      }));
      const missingRegions = this.requiredRegions(trainedGroup, exercises, optional).filter(region => !covered.has(region));
      if (missingRegions.length) return {
        isMonday: now.getDay() === 1, group: trainedGroup, missingRegions,
        reason: 'Todas as outras áreas obrigatórias já foram treinadas nesta semana'
      };
    }
    const done = new Set(recorded.flatMap(({ entry, exercise }) => [entry.exerciseId, ...(exercise ? [exercise.id] : [])]));
    const extra = exercises.find(exercise => optional.has(exercise.id) && !done.has(exercise.id));
    const optionalGroup = extra?.trainingGroupIds?.map(id => this.trainingGroup(id)).find(Boolean);
    if (optionalGroup && extra) return {
      isMonday: now.getDay() === 1, group: optionalGroup, missingRegions: extra.targetRegions ?? [],
      reason: 'Sugestão opcional'
    };
    return {
      isMonday: now.getDay() === 1,
      group: groups[0],
      missingRegions: groups[0] ? this.requiredRegions(groups[0], exercises, optional) : [],
      reason: groups[0] ? 'Todos os grupos obrigatórios já foram treinados nesta semana' : 'Cadastre um grupo de treino'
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
    const source = this.exercise(exerciseId);
    if (!source) {
      throw new Error('Exercício não encontrado.');
    }
    const exercise: WorkoutExercise = {
      id: createId('entry'),
      exerciseId,
      exerciseSnapshot: structuredClone(source),
      sets: [],
      seriesCount: 3,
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
      attempts: 0, changeId: crypto.randomUUID()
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
    const trainingGroupNames = (workout.trainingGroupIds ?? [])
      .map(id => this.trainingGroup(id)?.name)
      .filter((name): name is string => !!name);
    await this.saveWorkout({ ...workout, status: 'completed', endedAt, trainingGroupNames });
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
        attempts: 0, changeId: crypto.randomUUID(),
        deleted: true
      });
    }
    await transaction.objectStore('workouts').delete(workoutId);
    await transaction.objectStore('syncQueue').put({
      id: `workout:${workoutId}`,
      type: 'workout',
      entityId: workoutId,
      createdAt: deletedAt,
      attempts: 0, changeId: crypto.randomUUID(),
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
        attempts: 0, changeId: crypto.randomUUID()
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
        for (const muscle of this.workoutExercise(entry)?.muscleGroups ?? []) {
          completed.add(muscle);
        }
      }
    }
    return completed;
  }
}
