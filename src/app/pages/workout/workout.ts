import { Component, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Exercise, isExerciseRecorded, TrainingGroup, Workout, WorkoutExercise } from '../../core/models';
import { equipmentCategoryLabel } from '../../core/labels';
import { previousCatalogExerciseId } from '../../core/exercise-catalog';
import { essencialCatalogId, WorkoutStore } from '../../core/workout-store.service';
import { PersonalEssentialService } from '../../core/personal-essential.service';
import { LoadingIndicator } from '../../shared/loading-indicator';
import { ExerciseGifPicker } from '../../shared/exercise-gif-picker';
import { UpdateGuard } from '../../core/update-guard.service';

@Component({
  selector: 'app-workout',
  imports: [CommonModule, FormsModule, RouterLink, LoadingIndicator, ExerciseGifPicker],
  templateUrl: './workout.html',
  styleUrl: './workout.scss'
})
export class WorkoutPage implements OnDestroy {
  readonly store = inject(WorkoutStore);
  private readonly router = inject(Router);
  private readonly personalEssential = inject(PersonalEssentialService);
  readonly localWorkout = signal<Workout | null>(null);
  readonly followedCatalog = computed(() => {
    const catalogId = this.localWorkout()?.catalogId;
    return !!this.store.catalogs().find(catalog => catalog.id === catalogId)?.followedShareId;
  });
  readonly sessionMode = signal<'strength' | 'cardio'>('strength');
  readonly selectedCatalog = signal('');
  readonly showCatalogPicker = signal(false);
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
  readonly exerciseGroupFilter = signal('');
  readonly exercisePickerGroup = signal('');
  readonly showExercisePicker = signal(false);
  private exercisePickerDialog?: HTMLDialogElement;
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
  readonly expandedGroupIds = signal<Set<string>>(new Set());
  readonly startError = signal('');
  readonly cancelError = signal('');
  private initializedSelection = false;
  private canceling = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly pendingSaves = new Set<Promise<void>>();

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
      if (group && (!workout?.catalogId || exerciseGroups.has(id)) && !groups.some((item) => item.id === id)) {
        groups.push(group);
      }
    }
    return groups;
  });

  readonly filteredExercises = computed(() => {
    const query = this.exerciseQuery().trim().toLowerCase();
    const groupIds = this.localWorkout()?.trainingGroupIds ?? [];
    const filter = this.exerciseGroupFilter();
    const workout = this.localWorkout();
    return (workout ? this.store.exercisesForWorkout(workout) : []).filter((exercise) => {
      const queryMatches = !query || exercise.name.toLowerCase().includes(query);
      const groupMatches =
        !groupIds.length ||
        exercise.trainingGroupIds?.some((groupId) => groupIds.includes(groupId));
      return queryMatches && groupMatches && (!filter || exercise.trainingGroupIds?.includes(filter));
    });
  });

  readonly completedGroupIds = computed(() => {
    const workout = this.localWorkout();
    if (!workout) return new Set<string>();
    const missing = new Set(this.store.missingWorkoutRegions(workout).map(item => item.group.id));
    return new Set((workout.trainingGroupIds ?? []).filter(id => {
      const entries = workout.exercises.filter(entry => this.store.workoutExercise(entry)?.trainingGroupIds?.includes(id));
      return entries.length > 0 && entries.every(isExerciseRecorded) && !missing.has(id);
    }));
  });

  readonly pickerGroups = computed(() => {
    const ids = this.localWorkout()?.trainingGroupIds ?? [];
    const completed = this.completedGroupIds();
    return ids.map(id => this.store.trainingGroup(id)).filter((group): group is TrainingGroup => !!group)
      .sort((a, b) => Number(completed.has(a.id)) - Number(completed.has(b.id)));
  });

  readonly exerciseOptionsByGroup = computed(() => {
    const selected = this.localWorkout()?.trainingGroupIds ?? [];
    const groups = new Map<string, { group?: TrainingGroup; regions: Map<string, Exercise[]> }>();
    for (const exercise of this.filteredExercises()) {
      const ids = (exercise.trainingGroupIds ?? []).filter(id =>
        (!selected.length || selected.includes(id)) && (!this.exerciseGroupFilter() || id === this.exerciseGroupFilter()));
      const matches = ids.map(id => this.store.trainingGroup(id)).filter((group): group is TrainingGroup => !!group);
      for (const group of matches.length ? matches : [undefined]) {
        const key = group?.id ?? '';
        if (!groups.has(key)) groups.set(key, { group, regions: new Map() });
        const regions = groups.get(key)!.regions;
        const region = group?.regions.find(name => exercise.targetRegions?.includes(name)) ?? '';
        if (!regions.has(region)) regions.set(region, []);
        regions.get(region)!.push(exercise);
      }
    }
    return [...groups.entries()].map(([id, section]) => ({
      id,
      name: section.group?.name ?? 'Sem grupo',
      regions: [...section.regions.entries()].sort(([a], [b]) => {
        const order = section.group?.regions ?? [];
        return (a ? order.indexOf(a) : order.length) - (b ? order.indexOf(b) : order.length);
      }).map(([name, exercises]) => ({
        name, exercises: exercises.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      }))
    })).sort((a, b) => {
      const order = this.pickerGroups().map(group => group.id);
      return (order.indexOf(a.id) < 0 ? order.length : order.indexOf(a.id)) -
        (order.indexOf(b.id) < 0 ? order.length : order.indexOf(b.id));
    });
  });

  readonly recordedExercises = computed(() =>
    (this.localWorkout()?.exercises ?? []).filter(isExerciseRecorded).length
  );
  readonly exerciseSections = computed(() => {
    const sections = new Map<string, { id: string; name: string; entries: { entry: WorkoutExercise; index: number }[] }>();
    const workout = this.localWorkout();
    if (!workout) return [];
    for (const id of workout.trainingGroupIds ?? []) {
      const group = this.store.trainingGroup(id);
      if (group) sections.set(id, { id, name: group.name, entries: [] });
    }
    for (const [index, entry] of workout.exercises.entries()) {
      const id = this.entryGroupId(entry, workout);
      if (!sections.has(id)) sections.set(id, { id, name: this.store.trainingGroup(id)?.name ?? 'Sem grupo', entries: [] });
      sections.get(id)!.entries.push({ entry, index });
    }
    const completed = this.completedGroupIds();
    return [...sections.values()].sort((a, b) => Number(completed.has(a.id)) - Number(completed.has(b.id)));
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
    inject(UpdateGuard).register(() => !!this.localWorkout() || this.busy() || this.gifWorking());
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
        const lastEntry = restored.exercises.at(-1);
        this.expandedGroupIds.set(new Set(lastEntry ? [this.entryGroupId(lastEntry, restored)] : []));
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
    this.exercisePickerDialog?.close();
    this.imageLoadVersion++;
    this.clearImageUrls();
  }

  selectCatalog(catalogId: string): void {
    this.selectedCatalog.set(catalogId);
    this.showCatalogPicker.set(false);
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
      this.expandedGroupIds.update(groups => {
        const next = new Set(groups);
        next.delete(groupId);
        return next;
      });
    }
    this.localWorkout.set({ ...workout, trainingGroupIds: [...current] });
    await this.commit();
  }

  toggleExerciseSection(groupId: string): void {
    this.expandedGroupIds.update(current => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
  }

  private entryGroupId(entry: WorkoutExercise, workout: Workout): string {
    const ids = this.store.workoutExercise(entry)?.trainingGroupIds ?? [];
    return ids.find(id => workout.trainingGroupIds?.includes(id) && this.store.trainingGroup(id)) ??
      ids.find(id => this.store.trainingGroup(id)) ?? '';
  }

  openQuickExercise(): void {
    if (!this.entriesComplete() || this.followedCatalog()) {
      return;
    }
    this.creatingExercise.set(true);
    this.newExerciseImage.set(undefined);
    this.quickError.set('');
    this.newExerciseGroup.set(this.exerciseGroupFilter() || this.localWorkout()?.trainingGroupIds?.[0] || '');
    this.newExerciseRegion.set('');
  }

  async createExerciseInWorkout(): Promise<void> {
    if (!this.entriesComplete() || this.gifWorking()) {
      return;
    }
    this.quickError.set('');
    let group = this.store.trainingGroup(this.newExerciseGroup());
    if (!this.newExerciseName().trim() || !group || !this.newExerciseRegion()) {
      this.quickError.set('Informe o nome, o grupo e a região trabalhada.');
      return;
    }
    let exercise: Exercise;
    try {
      if (this.localWorkout()?.catalogId === essencialCatalogId) {
        await Promise.all([...this.pendingSaves]);
        await this.commit();
        const personal = await this.personalEssential.ensure();
        const current = this.localWorkout();
        if (!current || current.catalogId !== essencialCatalogId) throw new Error('O treino ativo mudou. Tente novamente.');
        const groupId = (id: string) => {
          const mapped = this.personalEssential.groupId(personal.userId, id);
          return this.store.trainingGroup(mapped) ? mapped : id;
        };
        const updated: Workout = {
          ...current, catalogId: personal.catalog.id, catalogName: personal.catalog.name,
          trainingGroupIds: current.trainingGroupIds?.map(groupId),
          exercises: current.exercises.map(entry => {
            const copyId = this.personalEssential.exerciseId(personal.userId, entry.exerciseId);
            if (!personal.catalog.exerciseIds.includes(copyId)) return entry;
            const snapshot = entry.exerciseSnapshot ?? this.store.exercise(entry.exerciseId);
            return {
              ...entry, exerciseId: copyId,
              exerciseSnapshot: snapshot ? { ...snapshot, id: copyId, trainingGroupIds: snapshot.trainingGroupIds?.map(groupId) } : undefined
            };
          })
        };
        await this.store.saveWorkout(updated);
        this.localWorkout.set(updated);
        this.selectedTrainingGroups.set(new Set(updated.trainingGroupIds ?? []));
        group = this.store.trainingGroup(groupId(group.id));
        if (!group) throw new Error('O grupo não está disponível na cópia pessoal.');
      }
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
    if (!workout || this.canceling || !this.entriesComplete()) {
      return;
    }
    const updated = this.store.addWorkoutExercise(workout, exerciseId);
    this.localWorkout.set(updated);
    const added = updated.exercises.at(-1);
    this.expandedEntryId.set(added?.id ?? null);
    if (added) this.expandedGroupIds.update(groups => new Set([...groups, this.entryGroupId(added, updated)]));
    this.closeExercisePicker();
    await this.commit();
  }

  updateEntry(entry: WorkoutExercise, field: 'seriesCount' | 'maxWeight', value: number | null): void {
    entry[field] = value;
    this.localWorkout.update((workout) => workout ? { ...workout } : workout);
    this.entryError.set('');
    this.queueSave();
  }

  adjustSeries(entry: WorkoutExercise, delta: number): void {
    const current = Number.isInteger(entry.seriesCount) ? entry.seriesCount! : 1;
    this.updateEntry(entry, 'seriesCount', Math.max(1, current + delta));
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

  openExercisePicker(dialog?: HTMLDialogElement, groupId = ''): void {
    if (this.entriesComplete()) {
      this.exercisePickerGroup.set(groupId);
      this.exerciseGroupFilter.set(groupId);
      this.showExercisePicker.set(true);
      this.exercisePickerDialog = dialog;
      dialog?.showModal();
    }
  }

  closeExercisePicker(): void {
    this.exercisePickerDialog?.close();
    this.exercisePickerDialog = undefined;
    this.showExercisePicker.set(false);
    this.creatingExercise.set(false);
    this.exerciseQuery.set('');
    this.exerciseGroupFilter.set('');
    this.exercisePickerGroup.set('');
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
    if (this.canceling) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.commit(), 350);
  }

  async commit(): Promise<void> {
    clearTimeout(this.saveTimer);
    if (this.canceling) return;
    const workout = this.localWorkout();
    if (workout) {
      const save = this.store.saveWorkout(workout);
      this.pendingSaves.add(save);
      try {
        await save;
      } finally {
        this.pendingSaves.delete(save);
      }
    }
  }

  async cancelWorkout(dialog: HTMLDialogElement): Promise<void> {
    const workout = this.localWorkout();
    if (!workout || this.busy()) return;
    this.busy.set(true);
    this.canceling = true;
    this.cancelError.set('');
    clearTimeout(this.saveTimer);
    try {
      const pending = await Promise.allSettled([...this.pendingSaves]);
      for (const result of pending) {
        if (result.status === 'rejected') console.error('Não foi possível salvar o treino antes do cancelamento.', result.reason);
      }
      await this.store.deleteWorkout(workout.id);
      this.imageLoadVersion++;
      this.clearImageUrls();
      this.localWorkout.set(null);
      dialog.close();
    } catch (error) {
      console.error('Não foi possível cancelar o treino.', error);
      this.cancelError.set('Não foi possível cancelar o treino. Tente novamente.');
      this.canceling = false;
      if (this.localWorkout()) this.queueSave();
      return;
    } finally {
      this.canceling = false;
      this.busy.set(false);
    }
    await this.router.navigateByUrl('/');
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

  exerciseHistory(exerciseId: string): {
    lastWeight: number | null; lastSets: number | null; lastDate: string | null; personalRecord: number | null;
  } {
    const sourceId = exerciseId.match(/^personal-essential-\d+-(frango-essencial-exercise-\d+)$/)?.[1] ?? exerciseId;
    const previousId = previousCatalogExerciseId(sourceId);
    const result: { lastWeight: number | null; lastSets: number | null; lastDate: string | null; personalRecord: number | null } = {
      lastWeight: null, lastSets: null, lastDate: null, personalRecord: null
    };
    const workouts = [...this.store.completedWorkouts()].sort((a, b) =>
      (b.endedAt ?? b.startedAt).localeCompare(a.endedAt ?? a.startedAt));
    for (const workout of workouts) {
      for (const entry of [...workout.exercises].reverse()) {
        if ((entry.exerciseId !== exerciseId && entry.exerciseId !== sourceId && entry.exerciseId !== previousId) ||
            !isExerciseRecorded(entry)) continue;
        const completedSets = entry.sets.filter(set => set.completed && Number.isFinite(set.weight) && set.weight >= 0);
        const weight = entry.maxWeight != null ? entry.maxWeight :
          completedSets.length ? Math.max(...completedSets.map(set => set.weight)) : null;
        if (weight === null) continue;
        if (result.lastWeight === null) {
          result.lastWeight = weight;
          result.lastSets = entry.seriesCount ?? completedSets.length;
          const date = workout.endedAt ?? workout.startedAt;
          result.lastDate = Number.isFinite(Date.parse(date)) ? date : null;
        }
        result.personalRecord = result.personalRecord === null ? weight : Math.max(result.personalRecord, weight);
      }
    }
    return result;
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
    const filter = this.exerciseGroupFilter();
    return this.missing().filter(item => !filter || item.group.id === filter).flatMap(item => item.regions);
  }

  private entriesComplete(): boolean {
    const invalid = this.localWorkout()?.exercises.find((entry) => !isExerciseRecorded(entry));
    if (!invalid) {
      return true;
    }
    this.entryError.set(`Preencha séries e carga máxima de ${this.store.workoutExerciseName(invalid)} ou remova o exercício.`);
    this.expandedEntryId.set(invalid.id);
    const workout = this.localWorkout();
    if (workout) this.expandedGroupIds.update(groups => new Set([...groups, this.entryGroupId(invalid, workout)]));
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
