import { Component, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Workout, WorkoutExercise, WorkoutSet } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';

@Component({
  selector: 'app-workout',
  imports: [CommonModule, FormsModule],
  templateUrl: './workout.html',
  styleUrl: './workout.scss'
})
export class WorkoutPage implements OnDestroy {
  readonly store = inject(WorkoutStore);
  private readonly router = inject(Router);
  readonly localWorkout = signal<Workout | null>(null);
  readonly sessionMode = signal<'strength' | 'cardio'>('strength');
  readonly selectedGym = signal('');
  readonly selectedTrainingGroups = signal<Set<string>>(new Set());
  readonly newGym = signal('');
  readonly exerciseQuery = signal('');
  readonly showExercisePicker = signal(false);
  readonly showMoreGroups = signal(false);
  readonly busy = signal(false);
  readonly imageUrls = signal<string[]>([]);
  readonly creatingExercise = signal(false);
  readonly newExerciseName = signal('');
  readonly newExerciseRegion = signal('');
  readonly newExerciseGroup = signal('');
  readonly quickError = signal('');
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  readonly filteredExercises = computed(() => {
    const query = this.exerciseQuery().trim().toLowerCase();
    const groupIds = this.localWorkout()?.trainingGroupIds ?? [];
    return this.store.exercises().filter((exercise) => {
      const queryMatches = !query || exercise.name.toLowerCase().includes(query);
      const groupMatches =
        !groupIds.length ||
        exercise.trainingGroupIds?.some((groupId) => groupIds.includes(groupId));
      return queryMatches && groupMatches;
    });
  });

  readonly completedSets = computed(() =>
    (this.localWorkout()?.exercises ?? []).reduce(
      (total, exercise) => total + exercise.sets.filter((set) => set.completed).length,
      0
    )
  );

  readonly totalSets = computed(() =>
    (this.localWorkout()?.exercises ?? []).reduce(
      (total, exercise) => total + exercise.sets.length,
      0
    )
  );

  constructor() {
    effect(() => {
      if (!this.store.ready() || this.localWorkout()) {
        return;
      }
      const active = this.store.activeWorkout();
      if (active) {
        this.localWorkout.set(structuredClone(active));
        this.selectedGym.set(active.gymId);
        this.selectedTrainingGroups.set(new Set(active.trainingGroupIds ?? []));
        void this.loadImages(active.id);
      } else if (this.store.gyms().length) {
        this.selectedGym.set(this.store.gyms()[0].id);
        const suggested = this.store.nextTrainingRecommendation().group?.id;
        this.selectedTrainingGroups.set(new Set(suggested ? [suggested] : []));
      }
    });
  }

  ngOnDestroy(): void {
    this.clearImageUrls();
  }

  async startWorkout(): Promise<void> {
    this.busy.set(true);
    try {
      let gymId = this.selectedGym();
      if (this.newGym().trim()) {
        gymId = (await this.store.addGym(this.newGym())).id;
      }
      if (!gymId) {
        return;
      }
      if (this.sessionMode() === 'strength' && !this.selectedTrainingGroups().size) {
        return;
      }
      const workout =
        this.sessionMode() === 'cardio'
          ? await this.store.startCardioWorkout(gymId)
          : await this.store.startWorkout(gymId, [...this.selectedTrainingGroups()]);
      this.localWorkout.set(structuredClone(workout));
      this.selectedGym.set(gymId);
      this.newGym.set('');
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
    this.creatingExercise.set(true);
    this.quickError.set('');
    this.newExerciseGroup.set(this.localWorkout()?.trainingGroupIds?.[0] ?? '');
    this.newExerciseRegion.set('');
  }

  async createExerciseInWorkout(): Promise<void> {
    this.quickError.set('');
    const group = this.store.trainingGroup(this.newExerciseGroup());
    if (!this.newExerciseName().trim() || !group || !this.newExerciseRegion()) {
      this.quickError.set('Informe o nome, o grupo e a região trabalhada.');
      return;
    }
    const exercise = await this.store.addExercise(
      this.newExerciseName(),
      this.exerciseMusclesForGroup(group.id),
      this.movementForGroup(group.id),
      undefined,
      [group.id],
      [this.newExerciseRegion()]
    );
    this.newExerciseName.set('');
    this.newExerciseRegion.set('');
    this.creatingExercise.set(false);
    await this.addExercise(exercise.id);
  }

  async addExercise(exerciseId: string): Promise<void> {
    const workout = this.localWorkout();
    if (!workout) {
      return;
    }
    const updated = this.store.addWorkoutExercise(workout, exerciseId);
    this.localWorkout.set(updated);
    this.showExercisePicker.set(false);
    this.exerciseQuery.set('');
    await this.commit();
  }

  addSet(exercise: WorkoutExercise): void {
    const lastSet = exercise.sets.at(-1);
    exercise.sets.push(
      this.store.createSet(lastSet?.weight ?? 0, lastSet?.reps ?? 0)
    );
    this.queueSave();
  }

  removeSet(exercise: WorkoutExercise, set: WorkoutSet): void {
    exercise.sets = exercise.sets.filter((candidate) => candidate.id !== set.id);
    this.queueSave();
  }

  removeExercise(entry: WorkoutExercise): void {
    this.localWorkout.update((workout) =>
      workout
        ? { ...workout, exercises: workout.exercises.filter((item) => item.id !== entry.id) }
        : workout
    );
    this.queueSave();
  }

  toggleSet(set: WorkoutSet): void {
    set.completed = !set.completed;
    void this.commit();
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

  async finishWorkout(): Promise<void> {
    const workout = this.localWorkout();
    if (!workout || this.busy()) {
      return;
    }
    this.busy.set(true);
    await this.commit();
    await this.store.finishWorkout(this.localWorkout()!);
    this.localWorkout.set(null);
    await this.router.navigateByUrl('/');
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
    for (const workout of this.store.completedWorkouts()) {
      const entry = workout.exercises.find((candidate) => candidate.exerciseId === exerciseId);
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
    const recommendation = this.store.nextTrainingRecommendation();
    const currentIds = this.localWorkout()?.trainingGroupIds ?? [];
    return recommendation.group && currentIds.includes(recommendation.group.id)
      ? recommendation.missingRegions
      : [];
  }

  regionsForQuickGroup(): string[] {
    return this.store.trainingGroup(this.newExerciseGroup())?.regions ?? [];
  }

  private exerciseMusclesForGroup(groupId: string) {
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
    return [...(mappings[groupId as keyof typeof mappings] ?? (['core'] as const))];
  }

  private movementForGroup(groupId: string): 'push' | 'pull' | 'legs' | 'core' {
    if (['group-legs', 'group-glutes'].includes(groupId)) {
      return 'legs';
    }
    if (groupId === 'group-abs') {
      return 'core';
    }
    if (['group-chest', 'group-triceps', 'group-shoulders'].includes(groupId)) {
      return 'push';
    }
    return 'pull';
  }

  private async loadImages(workoutId: string): Promise<void> {
    this.clearImageUrls();
    const images = await this.store.imagesForWorkout(workoutId);
    this.imageUrls.set(images.map((image) => URL.createObjectURL(image.blob)));
  }

  private clearImageUrls(): void {
    for (const url of this.imageUrls()) {
      URL.revokeObjectURL(url);
    }
    this.imageUrls.set([]);
  }
}
