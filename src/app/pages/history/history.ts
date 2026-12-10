import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Workout } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { muscleLabel } from '../../core/labels';
import { LoadingIndicator } from '../../shared/loading-indicator';

@Component({
  selector: 'app-history',
  imports: [CommonModule, FormsModule, LoadingIndicator],
  templateUrl: './history.html',
  styleUrl: './history.scss'
})
export class HistoryPage implements OnDestroy {
  readonly store = inject(WorkoutStore);
  readonly gymFilter = signal('');
  readonly query = signal('');
  readonly openWorkoutId = signal<string | null>(null);
  readonly imageUrls = signal<string[]>([]);
  readonly loadingImages = signal(false);
  readonly imageError = signal('');
  readonly pendingDelete = signal<Workout | null>(null);
  readonly deleting = signal(false);
  private imageLoadVersion = 0;

  readonly filteredWorkouts = computed(() => {
    const filter = this.gymFilter();
    const query = this.query().trim().toLowerCase();
    return this.store.completedWorkouts().filter((workout) => {
      const gymMatches = !filter ||
        (filter.startsWith('catalog:') && workout.catalogId === filter.slice(8)) ||
        (filter.startsWith('gym:') && !workout.catalogId && workout.gymId === filter.slice(4));
      const queryMatches =
        !query ||
        workout.note.toLowerCase().includes(query) ||
        workout.cardio?.type.toLowerCase().includes(query) ||
        workout.exercises.some((entry) =>
          this.store.workoutExerciseName(entry).toLowerCase().includes(query)
        );
      return gymMatches && queryMatches;
    });
  });

  ngOnDestroy(): void {
    this.imageLoadVersion++;
    this.clearImages();
  }

  async toggleWorkout(workout: Workout): Promise<void> {
    const version = ++this.imageLoadVersion;
    if (version === this.imageLoadVersion && this.openWorkoutId() === workout.id) {
      this.openWorkoutId.set(null);
      this.clearImages();
      this.loadingImages.set(false);
      return;
    }
    this.openWorkoutId.set(workout.id);
    this.clearImages();
    this.imageError.set('');
    this.loadingImages.set(true);
    try {
      const images = await this.store.imagesForWorkout(workout.id);
      if (this.openWorkoutId() === workout.id) {
        this.imageUrls.set(images.map((image) => URL.createObjectURL(image.blob)));
      }
    } catch (error) {
      console.error('Não foi possível carregar as fotos.', error);
      if (version === this.imageLoadVersion) this.imageError.set('Não foi possível carregar as fotos deste treino.');
    } finally {
      if (version === this.imageLoadVersion) this.loadingImages.set(false);
    }
  }

  volume(workout: Workout): number {
    return workout.exercises.reduce(
      (workoutTotal, exercise) =>
        workoutTotal +
        exercise.sets.reduce((setTotal, set) => setTotal + set.weight * set.reps, 0),
      0
    );
  }

  duration(workout: Workout): string {
    if (!workout.endedAt) {
      return '—';
    }
    const minutes = Math.max(
      1,
      Math.round(
        (new Date(workout.endedAt).getTime() - new Date(workout.startedAt).getTime()) /
          60000
      )
    );
    return `${minutes} min`;
  }

  totalSets(workout: Workout): number {
    return workout.exercises.reduce(
      (total, exercise) => total + (exercise.seriesCount ?? exercise.sets.length), 0
    );
  }

  hasDetailedVolume(workout: Workout): boolean {
    return workout.exercises.every((exercise) => exercise.seriesCount == null);
  }

  groupSummary(workout: Workout): string {
    if (workout.kind === 'cardio') {
      return `Cardio · ${workout.cardio?.type ?? 'Atividade'}`;
    }
    return (
      workout.trainingGroupIds
        ?.map((id) => this.store.trainingGroup(id)?.name)
        .filter(Boolean)
        .join(' + ') || 'Treino livre'
    );
  }

  requestDelete(workout: Workout, dialog: HTMLDialogElement): void {
    this.pendingDelete.set(workout);
    dialog.showModal();
  }

  async deleteWorkout(dialog: HTMLDialogElement): Promise<void> {
    const workout = this.pendingDelete();
    if (!workout || this.deleting()) {
      return;
    }
    this.deleting.set(true);
    try {
      await this.store.deleteWorkout(workout.id);
      this.openWorkoutId.set(null);
      this.clearImages();
      dialog.close();
      this.pendingDelete.set(null);
    } finally {
      this.deleting.set(false);
    }
  }

  prettyMuscle(muscle: string): string {
    return muscleLabel(muscle);
  }

  private clearImages(): void {
    for (const url of this.imageUrls()) {
      URL.revokeObjectURL(url);
    }
    this.imageUrls.set([]);
  }
}
