import { Component, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Exercise, isExerciseRecorded, Workout, WorkoutExercise } from '../../core/models';
import { equipmentCategoryLabel } from '../../core/labels';
import { previousCatalogExerciseId } from '../../core/exercise-catalog';
import { WorkoutStore } from '../../core/workout-store.service';
import { LoadingIndicator } from '../../shared/loading-indicator';
import { ExerciseGifPicker } from '../../shared/exercise-gif-picker';

@Component({
  selector: 'app-workout',
  imports: [CommonModule, FormsModule, RouterLink, LoadingIndicator, ExerciseGifPicker],
  templateUrl: './workout.html',
  styleUrl: './workout.scss'
})
export class WorkoutPage implements OnDestroy {
  readonly store = inject(WorkoutStore);
  private readonly router = inject(Router);
  readonly localWorkout = signal<Workout | null>(null);
  readonly followedCatalog = computed(() => {
    const catalogId = this.localWorkout()?.catalogId;
    return !!this.store.catalogs().find(catalog => catalog.id === catalogId)?.followedShareId;
  });
  readonly sessionMode = signal<'strength' | 'cardio'>('strength');
  readonly selectedCatalog = signal('');
  readonly catalog = computed(() =>
    this.store.catalogs().find(item => item.id === this.selectedCatalog())
  );
  readonly availableGroups = computed(() => {
    const ids = new Set(this.catalog()?.exerciseIds ?? []);
    const groups = new Set(this.store.exercises().filter(item => ids.has(item.id))
      .flatMap(item => item.trainingGroupIds ?? []));
    return this.store.selectableTrainingGroups().filter(item => groups.has(item.id));
  });
  readonly selectedTrainingGroups = signal<Set<string>>(new Set());
  readonly exerciseQuery = signal('');
  readonly showExercisePicker = signal(false);
  readonly showMoreGroups = signal(false);
  readonly busy = signal(false);
  readonly imageUrls = signal<string[]>([]);
  readonly loadingImages = signal(false);
  readonly imageError = signal('');
  private imageLoadVersion = 0;
  readonly creatingExercise = signal(false);
  readonly newExerciseName = signal('');
  readonly newExerciseImage = signal<string | undefined>(undefined);
  readonly gifWorking = signal(false);
  readonly newExerciseRegion = signal('');
  readonly newExerciseGroup = signal('');
  readonly newExerciseEquipment = signal('');
  readonly newExerciseEquipmentCategory = signal<Exercise['equipmentCategory'] | ''>('');
  readonly equipmentLabel = equipmentCategoryLabel;
  readonly quickError = signal('');
  readonly entryError = signal('');
  readonly expandedEntryId = signal<string | null>(null);
  readonly startError = signal('');
  private initializedSelection = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  readonly activeTrainingGroups = computed(() => {
    const workout = this.localWorkout();
    const exerciseGroups = new Set(workout
      ? this.store.exercisesForWorkout(workout).flatMap(exercise => exercise.trainingGroupIds ?? [])
      : []);
    const groups = this.store.selectableTrainingGroups().filter(group =>
      !workout?.catalogId || exerciseGroups.has(group.id)
    );
    for (const id of this.localWorkout()?.trainingGroupIds ?? []) {
      const group = this.store.trainingGroup(id);
      if (group && !groups.some((item) => item.id === id)) {
        groups.push(group);
      }
    }
    return groups;
  });

  readonly filteredExercises = computed(() => {
    const query = this.exerciseQuery().trim().toLowerCase();
    const groupIds = this.localWorkout()?.trainingGroupIds ?? [];
    const workout = this.localWorkout();
    return (workout ? this.store.exercisesForWorkout(workout) : []).filter((exercise) => {
      const queryMatches = !query || exercise.name.toLowerCase().includes(query);
      const groupMatches =
        !groupIds.length ||
        exercise.trainingGroupIds?.some((groupId) => groupIds.includes(groupId));
      return queryMatches && groupMatches;
    });
  });

  readonly recordedExercises = computed(() =>
    (this.localWorkout()?.exercises ?? []).filter(isExerciseRecorded).length
  );
  readonly exerciseSections = computed(() => {
    const sections = new Map<string, { id: string; name: string; entries: { entry: WorkoutExercise; index: number }[] }>();
    for (const [index, entry] of (this.localWorkout()?.exercises ?? []).entries()) {
      const exercise = this.store.workoutExercise(entry);
      const group = exercise?.trainingGroupIds?.map(id => this.store.trainingGroup(id)).find(Boolean);
      const id = group?.id ?? '';
      if (!sections.has(id)) sections.set(id, { id, name: group?.name ?? 'Sem grupo', entries: [] });
      sections.get(id)!.entries.push({ entry, index });
    }
    return [...sections.values()];
  });
  readonly missing = computed(() => {
    const workout = this.localWorkout();
    return workout ? this.store.missingWorkoutRegions(workout) : [];
  });
  readonly nextExercise = computed(() => {
    const workout = this.localWorkout();
    return workout && workout.exercises.length && workout.exercises.every(isExerciseRecorded)
      ? this.store.nextWorkoutExercise(workout)
      : undefined;
  });

  constructor() {
    effect(() => {
      if (!this.store.ready() || this.localWorkout()) {
        return;
      }
      const active = this.store.activeWorkout();
      if (active) {
        const restored = structuredClone(active);
        for (const entry of restored.exercises) {
          if (entry.seriesCount === undefined && entry.maxWeight === undefined) {
            const completed = entry.sets.filter((set) => set.completed);
            entry.seriesCount = completed.length || null;
            entry.maxWeight = completed.length ? Math.max(...completed.map((set) => set.weight)) : null;
          }
        }
        this.localWorkout.set(restored);
        this.expandedEntryId.set(restored.exercises.at(-1)?.id ?? null);
        this.selectedCatalog.set(active.catalogId ?? '');
        this.selectedTrainingGroups.set(new Set(active.trainingGroupIds ?? []));
        void this.loadImages(active.id);
      } else if (!this.initializedSelection) {
        this.initializedSelection = true;
        this.selectedCatalog.set(this.store.catalogs()[0]?.id ?? '');
        const suggested = this.store.nextTrainingRecommendation().group?.id;
        const available = this.availableGroups();
        this.selectedTrainingGroups.set(new Set(
          suggested && available.some(group => group.id === suggested)
            ? [suggested]
            : available[0] ? [available[0].id] : []
        ));
      }
    });
  }

  ngOnDestroy(): void {
    this.imageLoadVersion++;
    this.clearImageUrls();
  }

  selectCatalog(catalogId: string): void {
    this.selectedCatalog.set(catalogId);
    this.startError.set('');
    const groups = this.availableGroups();
    this.selectedTrainingGroups.set(new Set(groups[0] ? [groups[0].id] : []));
  }

  async startWorkout(): Promise<void> {
    if (this.busy()) return;
    const catalog = this.catalog();
    if (!catalog) {
      this.startError.set('Selecione um catálogo.');
      return;
    }
    if (this.sessionMode() === 'strength' && !this.selectedTrainingGroups().size) {
      this.startError.set('Selecione pelo menos um grupo muscular.');
      return;
    }
    this.busy.set(true);
    this.startError.set('');
    try {
      const workout =
        this.sessionMode() === 'cardio'
          ? await this.store.startCardioWorkout('', catalog)
          : await this.store.startWorkout('', [...this.selectedTrainingGroups()], catalog);
      this.localWorkout.set(structuredClone(workout));
    } catch (error) {
      console.error('Não foi possível iniciar o treino.', error);
      this.startError.set('Não foi possível iniciar o treino. Tente novamente.');
    } finally {
      this.busy.set(false);
    }
  }

  selectSessionMode(mode: 'strength' | 'cardio'): void {
    this.sessionMode.set(mode);
  }

  toggleTrainingGroup(groupId: string): void {
    this.selectedTrainingGroups.update((current) => {
      const next = new Set(current);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  }

  async toggleActiveGroup(groupId: string): Promise<void> {
    const workout = this.localWorkout();
    if (!workout) {
      return;
    }
    const current = new Set(workout.trainingGroupIds ?? []);
    if (current.has(groupId)) {
      if (current.size === 1) {
        return;
      }
      current.delete(groupId);
    } else {
      current.add(groupId);
    }
    this.localWorkout.set({ ...workout, trainingGroupIds: [...current] });
    await this.commit();
  }

  openQuickExercise(): void {
    if (!this.entriesComplete() || this.followedCatalog()) {
      return;
    }
    this.creatingExercise.set(true);
    this.newExerciseImage.set(undefined);
    this.quickError.set('');
    this.newExerciseGroup.set(this.localWorkout()?.trainingGroupIds?.[0] ?? '');
    this.newExerciseRegion.set('');
  }

  async createExerciseInWorkout(): Promise<void> {
    if (!this.entriesComplete() || this.gifWorking()) {
      return;
    }
    this.quickError.set('');
    const group = this.store.trainingGroup(this.newExerciseGroup());
    if (!this.newExerciseName().trim() || !group || !this.newExerciseRegion()) {
      this.quickError.set('Informe o nome, o grupo e a região trabalhada.');
      return;
    }
    let exercise: Exercise;
    try {
      exercise = await this.store.addExercise(
        this.newExerciseName(),
        this.exerciseMusclesForGroup(group.id),
        this.movementForGroup(group.id),
        this.newExerciseEquipment(),
        [group.id],
        [this.newExerciseRegion()],
        this.newExerciseEquipmentCategory() || undefined,
        this.localWorkout()?.catalogId,
        this.newExerciseImage()
      );
    } catch (error) {
      console.error('Não foi possível criar o exercício.', error);
      this.quickError.set(error instanceof Error ? error.message : 'Não foi possível criar o exercício.');
      return;
    }
    this.newExerciseName.set('');
    this.newExerciseImage.set(undefined);
    this.newExerciseRegion.set('');
    this.newExerciseEquipment.set('');
    this.newExerciseEquipmentCategory.set('');
    this.creatingExercise.set(false);
    await this.addExercise(exercise.id);
  }

  async addExercise(exerciseId: string): Promise<void> {
    const workout = this.localWorkout();
    if (!workout || !this.entriesComplete()) {
      return;
    }
    const updated = this.store.addWorkoutExercise(workout, exerciseId);
    this.localWorkout.set(updated);
    this.expandedEntryId.set(updated.exercises.at(-1)?.id ?? null);
    this.showExercisePicker.set(false);
    this.exerciseQuery.set('');
    await this.commit();
  }

  updateEntry(entry: WorkoutExercise, field: 'seriesCount' | 'maxWeight', value: number | null): void {
    entry[field] = value;
    this.localWorkout.update((workout) => workout ? { ...workout } : workout);
    this.entryError.set('');
    this.queueSave();
  }

  removeExercise(entry: WorkoutExercise): void {
    this.localWorkout.update((workout) =>
      workout
        ? { ...workout, exercises: workout.exercises.filter((item) => item.id !== entry.id) }
        : workout
    );
    if (this.expandedEntryId() === entry.id) this.expandedEntryId.set(null);
    this.entryError.set('');
    this.queueSave();
  }

  openExercisePicker(): void {
    if (this.entriesComplete()) {
      this.showExercisePicker.set(true);
    }
  }

  async addSuggestedExercise(): Promise<void> {
    const workout = this.localWorkout();
    const suggestion = this.nextExercise();
    if (!workout || !suggestion?.exercise || !this.entriesComplete()) {
      return;
    }
    if (suggestion.nextGroup) {
      this.localWorkout.set({
        ...workout,
        trainingGroupIds: [...(workout.trainingGroupIds ?? []), suggestion.group.id]
      });
    }
    await this.addExercise(suggestion.exercise.id);
  }

  queueSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.commit(), 350);
  }

  async commit(): Promise<void> {
    clearTimeout(this.saveTimer);
    const workout = this.localWorkout();
    if (workout) {
      await this.store.saveWorkout(workout);
    }
  }

  async finishWorkout(dialog: HTMLDialogElement): Promise<void> {
    const workout = this.localWorkout();
    if (!workout || this.busy() || !this.entriesComplete()) {
      return;
    }
    if (workout.kind !== 'cardio' && this.missing().length) {
      dialog.showModal();
      return;
    }
    await this.completeWorkout();
  }

  async completeWorkout(): Promise<void> {
    if (!this.localWorkout() || this.busy() || !this.entriesComplete()) {
      return;
    }
    this.busy.set(true);
    try {
      await this.commit();
      await this.store.finishWorkout(this.localWorkout()!);
      this.localWorkout.set(null);
      await this.router.navigateByUrl('/');
    } finally {
      this.busy.set(false);
    }
  }

  async attachPhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const workout = this.localWorkout();
    if (!file || !workout) {
      return;
    }
    this.busy.set(true);
    try {
      await this.store.addImage(workout, file);
      const updated = this.store.workouts().find((item) => item.id === workout.id);
      if (updated) {
        this.localWorkout.set(structuredClone(updated));
        await this.loadImages(updated.id);
      }
    } finally {
      input.value = '';
      this.busy.set(false);
    }
  }

  exerciseHistory(exerciseId: string): string {
    const previousId = previousCatalogExerciseId(exerciseId);
    for (const workout of this.store.completedWorkouts()) {
      const entry = workout.exercises.find((candidate) => candidate.exerciseId === exerciseId) ??
        workout.exercises.find((candidate) => previousId && candidate.exerciseId === previousId);
      if (entry?.seriesCount != null && entry.maxWeight != null) {
        return `Último: ${entry.seriesCount} séries · ${entry.maxWeight} kg`;
      }
      if (entry?.sets.length) {
        const best = entry.sets.reduce((current, next) =>
          next.weight > current.weight ? next : current
        );
        return `Último: ${best.weight || '—'} kg × ${best.reps}`;
      }
    }
    return 'Primeiro registro deste exercício';
  }

  trainingGroupName(): string {
    return (
      this.localWorkout()
        ?.trainingGroupIds?.map((id) => this.store.trainingGroup(id)?.name)
        .filter(Boolean)
        .join(' + ') || 'Grupo do treino'
    );
  }

  missingRegions(): string[] {
    return this.missing().flatMap((item) => item.regions);
  }

  private entriesComplete(): boolean {
    const invalid = this.localWorkout()?.exercises.find((entry) => !isExerciseRecorded(entry));
    if (!invalid) {
      return true;
    }
    this.entryError.set(`Preencha séries e carga máxima de ${this.store.workoutExerciseName(invalid)} ou remova o exercício.`);
    this.expandedEntryId.set(invalid.id);
    return false;
  }

  regionsForQuickGroup(): string[] {
    return this.store.trainingGroup(this.newExerciseGroup())?.regions ?? [];
  }

  private exerciseMusclesForGroup(groupId: string) {
    const example = this.store.exercises().find((exercise) =>
      exercise.trainingGroupIds?.includes(groupId) &&
      exercise.targetRegions?.includes(this.newExerciseRegion())
    );
    if (example) {
      return [...example.muscleGroups];
    }
    const mappings = {
      'group-biceps': ['biceps'] as const,
      'group-triceps': ['triceps'] as const,
      'group-chest': ['chest'] as const,
      'group-back': ['upper-back'] as const,
      'group-forearms': ['forearms'] as const,
      'group-trapezius': ['upper-back'] as const,
      'group-shoulders': ['shoulders'] as const,
      'group-legs': ['quadriceps'] as const,
      'group-abs': ['core'] as const,
      'group-glutes': ['glutes'] as const
    };
    return [...(mappings[groupId as keyof typeof mappings] ?? [])];
  }

  private movementForGroup(groupId: string): Exercise['movement'] {
    const example = this.store.exercises().find((exercise) =>
      exercise.trainingGroupIds?.includes(groupId) &&
      exercise.targetRegions?.includes(this.newExerciseRegion())
    );
    if (example) {
      return example.movement;
    }
    if (['group-legs', 'group-glutes'].includes(groupId)) {
      return 'legs';
    }
    if (groupId === 'group-abs') {
      return 'core';
    }
    if (['group-chest', 'group-triceps', 'group-shoulders'].includes(groupId)) {
      return 'push';
    }
    if (['group-biceps', 'group-back', 'group-forearms', 'group-trapezius'].includes(groupId)) return 'pull';
    return 'unclassified';
  }

  private async loadImages(workoutId: string): Promise<void> {
    const version = ++this.imageLoadVersion;
    this.clearImageUrls();
    this.loadingImages.set(true);
    this.imageError.set('');
    try {
      const images = await this.store.imagesForWorkout(workoutId);
      if (version === this.imageLoadVersion) {
        this.imageUrls.set(images.map((image) => URL.createObjectURL(image.blob)));
      }
    } catch (error) {
      console.error('Não foi possível carregar as fotos.', error);
      if (version === this.imageLoadVersion) this.imageError.set('Não foi possível carregar as fotos deste treino.');
    } finally {
      if (version === this.imageLoadVersion) this.loadingImages.set(false);
    }
  }

  private clearImageUrls(): void {
    for (const url of this.imageUrls()) {
      URL.revokeObjectURL(url);
    }
    this.imageUrls.set([]);
  }
}
