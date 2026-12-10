import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Exercise, MuscleGroup, muscleGroups } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { equipmentCategoryLabel, muscleLabel } from '../../core/labels';
import { LoadingIndicator } from '../../shared/loading-indicator';
import { ExerciseGifPicker } from '../../shared/exercise-gif-picker';

@Component({
  selector: 'app-library',
  imports: [CommonModule, FormsModule, RouterLink, LoadingIndicator, ExerciseGifPicker],
  templateUrl: './library.html',
  styleUrl: './library.scss'
})
export class LibraryPage {
  readonly store = inject(WorkoutStore);
  readonly catalogId = inject(ActivatedRoute).snapshot.paramMap.get('catalogId') ?? '';
  readonly catalog = computed(() => this.store.catalogs().find(item => item.id === this.catalogId));
  readonly editableGroups = computed(() => this.store.selectableTrainingGroups().filter(group => !group.followedShareId));
  readonly catalogGroups = computed(() => {
    const ids = new Set(this.catalog()?.exerciseIds ?? []);
    const groupIds = new Set(this.store.exercises().filter(exercise => ids.has(exercise.id))
      .flatMap(exercise => exercise.trainingGroupIds ?? []));
    return this.store.selectableTrainingGroups().filter(group => groupIds.has(group.id));
  });
  readonly muscles = muscleGroups;
  readonly query = signal('');
  readonly muscleFilter = signal<MuscleGroup | ''>('');
  readonly groupFilter = signal('');
  readonly adding = signal(false);
  readonly name = signal('');
  readonly movement = signal<Exercise['movement']>('push');
  readonly equipment = signal('');
  readonly equipmentCategory = signal<Exercise['equipmentCategory'] | ''>('');
  readonly imageDataUrl = signal<string | undefined>(undefined);
  readonly gifWorking = signal(false);
  readonly equipmentLabel = equipmentCategoryLabel;
  readonly selectedMuscles = signal<Set<MuscleGroup>>(new Set());
  readonly selectedTrainingGroup = signal('');
  readonly selectedTargets = signal<Set<string>>(new Set());
  readonly error = signal('');
  readonly busyMessage = signal('');
  readonly editingExercise = signal<Exercise | null>(null);
  readonly managingGroups = signal(false);
  readonly editingGroupId = signal<string | null>(null);
  readonly groupName = signal('');
  readonly groupRegions = signal('');

  readonly filteredExercises = computed(() => {
    const query = this.query().trim().toLowerCase();
    const muscle = this.muscleFilter();
    const group = this.groupFilter();
    const ids = new Set(this.catalog()?.exerciseIds ?? []);
    return this.store.selectableExercises().filter((exercise) => {
      const queryMatches = !query || exercise.name.toLowerCase().includes(query);
      const muscleMatches = !muscle || exercise.muscleGroups.includes(muscle);
      const groupMatches = !group || exercise.trainingGroupIds?.includes(group);
      return ids.has(exercise.id) && queryMatches && muscleMatches && groupMatches;
    });
  });

  toggleMuscle(muscle: MuscleGroup): void {
    this.selectedMuscles.update((current) => {
      const next = new Set(current);
      if (next.has(muscle)) {
        next.delete(muscle);
      } else {
        next.add(muscle);
      }
      return next;
    });
  }

  selectTrainingGroup(groupId: string): void {
    this.selectedTrainingGroup.set(groupId);
    this.selectedTargets.set(new Set());
  }

  toggleTarget(region: string): void {
    this.selectedTargets.update((current) => {
      const next = new Set(current);
      if (next.has(region)) {
        next.delete(region);
      } else {
        next.add(region);
      }
      return next;
    });
  }

  async toggleOptional(exercise: Exercise): Promise<void> {
    const catalog = this.catalog();
    if (!catalog || catalog.followedShareId || this.busyMessage()) return;
    const optional = new Set(catalog.optionalExerciseIds ?? []);
    if (optional.has(exercise.id)) optional.delete(exercise.id); else optional.add(exercise.id);
    this.busyMessage.set('Salvando preferência do catálogo...');
    this.error.set('');
    try {
      const { optionalExerciseIds: _, ...rest } = catalog;
      await this.store.saveCatalog(optional.size ? { ...rest, optionalExerciseIds: [...optional] } : rest);
    } catch (error) {
      console.error('Não foi possível atualizar o exercício opcional.', error);
      this.error.set('Não foi possível atualizar o exercício opcional. Tente novamente.');
    } finally {
      this.busyMessage.set('');
    }
  }

  editGroup(groupId: string): void {
    const group = this.store.trainingGroup(groupId);
    if (!group) {
      return;
    }
    this.editingGroupId.set(group.id);
    this.groupName.set(group.name);
    this.groupRegions.set(group.regions.join(', '));
  }

  newGroup(): void {
    this.editingGroupId.set('');
    this.groupName.set('');
    this.groupRegions.set('');
  }

  async saveGroup(): Promise<void> {
    if (this.busyMessage()) return;
    const regions = this.groupRegions()
      .split(',')
      .map((region) => region.trim())
      .filter(Boolean);
    if (!this.groupName().trim() || !regions.length) {
      this.error.set('Informe o nome do grupo e pelo menos uma região.');
      return;
    }

    this.busyMessage.set('Salvando grupo...');
    try {
      if (this.editingGroupId()) {
        const existing = this.store.trainingGroup(this.editingGroupId()!);
        if (existing) {
          await this.store.saveTrainingGroup({
            ...existing,
            name: this.groupName().trim(),
            regions
          });
        }
      } else {
        await this.store.addTrainingGroup(this.groupName(), regions);
      }
      this.editingGroupId.set(null);
      this.groupName.set('');
      this.groupRegions.set('');
      this.error.set('');
    } catch (error) {
      console.error('Não foi possível salvar o grupo.', error);
      this.error.set('Não foi possível salvar o grupo. Tente novamente.');
    } finally {
      this.busyMessage.set('');
    }
  }

  async saveExercise(): Promise<void> {
    if (this.busyMessage() || this.gifWorking()) return;
    this.error.set('');
    if (
      !this.name().trim() ||
      !this.selectedTrainingGroup()
    ) {
      this.error.set('Adicione nome e grupo principal.');
      return;
    }
    if ((this.selectedMuscles().size === 0) !== (this.movement() === 'unclassified')) {
      this.error.set('Selecione músculos e movimento, ou deixe ambos sem classificação.');
      return;
    }
    this.busyMessage.set('Salvando exercício...');
    try {
      const existing = this.editingExercise();
      if (existing) {
        await this.store.saveExercise({
          ...existing,
          name: this.name().trim(),
          muscleGroups: [...this.selectedMuscles()],
          movement: this.movement(),
          equipment: this.equipment().trim() || undefined,
          trainingGroupIds: [this.selectedTrainingGroup()],
          targetRegions: [...this.selectedTargets()],
          equipmentCategory: this.equipmentCategory() || undefined,
          imageDataUrl: this.imageDataUrl(),
          custom: true
        });
      } else {
        await this.store.addExercise(
          this.name(),
          [...this.selectedMuscles()],
          this.movement(),
          this.equipment(),
          [this.selectedTrainingGroup()],
          [...this.selectedTargets()],
          this.equipmentCategory() || undefined,
          this.catalogId,
          this.imageDataUrl()
        );
      }
    } catch (error) {
      console.error('Não foi possível salvar o exercício.', error);
      this.error.set('Não foi possível salvar o exercício. Tente novamente.');
      return;
    } finally {
      this.busyMessage.set('');
    }
    this.name.set('');
    this.equipment.set('');
    this.equipmentCategory.set('');
    this.selectedMuscles.set(new Set());
    this.selectedTrainingGroup.set('');
    this.selectedTargets.set(new Set());
    this.adding.set(false);
    this.editingExercise.set(null);
    this.imageDataUrl.set(undefined);
  }

  newExercise(): void {
    this.editingExercise.set(null);
    this.name.set('');
    this.movement.set('push');
    this.equipment.set('');
    this.equipmentCategory.set('');
    this.imageDataUrl.set(undefined);
    this.selectedMuscles.set(new Set());
    this.selectedTrainingGroup.set('');
    this.selectedTargets.set(new Set());
    this.error.set('');
    this.adding.set(true);
  }

  editExercise(exercise: Exercise): void {
    this.editingExercise.set(exercise);
    this.name.set(exercise.name);
    this.movement.set(exercise.movement);
    this.equipment.set(exercise.equipment ?? '');
    this.equipmentCategory.set(exercise.equipmentCategory ?? '');
    this.imageDataUrl.set(exercise.imageDataUrl);
    this.selectedMuscles.set(new Set(exercise.muscleGroups));
    this.selectedTrainingGroup.set(exercise.trainingGroupIds?.[0] ?? '');
    this.selectedTargets.set(new Set(exercise.targetRegions ?? []));
    this.error.set('');
    this.adding.set(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  prettyMuscle(muscle: string): string {
    return muscleLabel(muscle);
  }

  async selectImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 1024 * 1024) {
      this.error.set('Escolha uma imagem JPEG, PNG ou WebP de até 1 MB.');
      return;
    }
    this.busyMessage.set('Preparando imagem...');
    try {
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string'
          ? resolve(reader.result) : reject(new Error('Imagem inválida.'));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      this.imageDataUrl.set(image);
      this.error.set('');
    } catch (error) {
      console.error('Não foi possível ler a imagem.', error);
      this.error.set('Não foi possível ler a imagem. Tente novamente.');
    } finally {
      this.busyMessage.set('');
    }
  }
}
