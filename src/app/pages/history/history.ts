import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Workout } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { muscleLabel } from '../../core/labels';
import { LoadingIndicator } from '../../shared/loading-indicator';
import { UpdateGuard } from '../../core/update-guard.service';
import { WorkoutShareService } from '../../core/workout-share.service';
import { SyncService } from '../../core/sync.service';

@Component({
  selector: 'app-history',
  imports: [CommonModule, FormsModule, LoadingIndicator],
  templateUrl: './history.html',
  styleUrl: './history.scss'
})
export class HistoryPage implements OnDestroy {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);
  private readonly shares = inject(WorkoutShareService);
  readonly catalogFilter = signal('');
  readonly query = signal('');
  readonly openWorkoutId = signal<string | null>(null);
  readonly imageUrls = signal<string[]>([]);
  readonly loadingImages = signal(false);
  readonly imageError = signal('');
  readonly pendingDelete = signal<Workout | null>(null);
  readonly deleting = signal(false);
  readonly sharing = signal(false);
  readonly shareError = signal('');
  readonly shareUrl = signal('');
  readonly sharedWorkoutId = signal('');
  readonly copied = signal(false);
  readonly supportsNativeShare = typeof navigator.share === 'function';
  private imageLoadVersion = 0;

  constructor() {
    inject(UpdateGuard).register(() => this.deleting() || this.sharing());
  }

  readonly filteredWorkouts = computed(() => {
    const filter = this.catalogFilter();
    const query = this.query().trim().toLowerCase();
    return this.store.completedWorkouts().filter((workout) => {
      const catalogMatches = !filter || workout.catalogId === filter;
      const queryMatches =
        !query ||
        workout.note.toLowerCase().includes(query) ||
        workout.cardio?.type.toLowerCase().includes(query) ||
        workout.exercises.some((entry) =>
          this.store.workoutExerciseName(entry).toLowerCase().includes(query)
        );
      return catalogMatches && queryMatches;
    });
  });

  ngOnDestroy(): void {
    this.imageLoadVersion++;
    this.clearImages();
  }

  async toggleWorkout(workout: Workout): Promise<void> {
    if (this.sharing()) return;
    this.shareError.set('');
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

  async shareWorkout(workout: Workout): Promise<void> {
    if (this.sharing()) return;
    this.shareError.set('');
    this.shareUrl.set('');
    this.copied.set(false);
    if (!this.sync.userName() || !this.sync.online()) {
      this.shareError.set('Entre na sua conta e conecte-se à internet para compartilhar.');
      return;
    }
    this.sharing.set(true);
    try {
      const id = await this.shares.publish(workout);
      this.sharedWorkoutId.set(workout.id);
      this.shareUrl.set(`${location.origin}/shared-workout/${encodeURIComponent(id)}`);
    } catch (error) {
      console.error('Não foi possível compartilhar o treino.', error);
      this.shareError.set(error instanceof Error ? error.message : 'Não foi possível compartilhar o treino.');
    } finally {
      this.sharing.set(false);
    }
  }

  async copyShareLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.shareUrl());
      this.copied.set(true);
      this.shareError.set('');
    } catch (error) {
      console.error('Não foi possível copiar o link.', error);
      this.shareError.set('Não foi possível copiar o link. Selecione e copie o endereço abaixo.');
    }
  }

  async sendShareLink(): Promise<void> {
    try {
      await navigator.share({ title: 'Treino compartilhado · Bora Frango!', url: this.shareUrl() });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error('Não foi possível enviar o link.', error);
      this.shareError.set('Não foi possível enviar o link. Copie o endereço abaixo.');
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
