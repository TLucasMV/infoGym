import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Exercise, MuscleGroup, muscleGroups } from '../../core/models';
import { essencialCatalogId, WorkoutStore } from '../../core/workout-store.service';
import { PersonalEssentialService } from '../../core/personal-essential.service';
import { SyncService } from '../../core/sync.service';
import { essencialExercises, essencialGroups } from '../../core/frango-essencial';
import { equipmentCategoryLabel, muscleLabel } from '../../core/labels';
import { LoadingIndicator } from '../../shared/loading-indicator';
import { ExerciseGifPicker } from '../../shared/exercise-gif-picker';
import { UpdateGuard } from '../../core/update-guard.service';

@Component({
  selector: 'app-library',
  imports: [CommonModule, FormsModule, RouterLink, LoadingIndicator, ExerciseGifPicker],
  templateUrl: './library.html',
  styleUrl: './library.scss'
})
export class LibraryPage {
  readonly store = inject(WorkoutStore);
  private readonly router = inject(Router);
  private readonly personalEssential = inject(PersonalEssentialService);
  private readonly sync = inject(SyncService);
  readonly catalogId = signal(inject(ActivatedRoute).snapshot.paramMap.get('catalogId') ?? '');
  readonly catalog = computed(() => this.store.catalogs().find(item => item.id === this.catalogId()));
  readonly editableGroups = computed(() => {
    const groups = this.store.selectableTrainingGroups().filter(group => !group.followedShareId);
    if (this.catalogId() !== essencialCatalogId) return groups;
    const userId = this.sync.userId();
    const personal = userId === null ? undefined : this.store.catalogs()
      .find(item => item.id === `catalog-frango-essencial-user-${userId}`);
    const exerciseIds = new Set((personal ?? this.catalog())?.exerciseIds ?? []);
    const groupIds = new Set(this.store.exercises().filter(item => exerciseIds.has(item.id))
      .flatMap(item => item.trainingGroupIds ?? []));
    return groups.filter(group => groupIds.has(group.id));
  });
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
  readonly optional = signal(false);
  readonly managingGroups = signal(false);
  readonly editingGroupId = signal<string | null>(null);
  readonly groupName = signal('');
  readonly groupRegions = signal('');

  constructor() {
    inject(UpdateGuard).register(() => this.adding() || this.managingGroups() || !!this.busyMessage() || this.gifWorking());
  }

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

  editGroup(groupId: string): void {
    const userId = this.sync.userId();
    const personalId = userId === null ? '' : `catalog-frango-essencial-user-${userId}`;
    const personalGroupId = userId === null ? '' : this.personalEssential.groupId(userId, groupId);
    const group = (this.catalogId() === essencialCatalogId || essencialGroups.some(item => item.id === groupId)) &&
      this.store.catalogs().some(item => item.id === personalId)
      ? this.store.trainingGroup(personalGroupId) ?? this.store.trainingGroup(groupId)
      : this.store.trainingGroup(groupId);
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
      const needsPersonal = this.catalogId() === essencialCatalogId ||
        essencialGroups.some(group => group.id === this.editingGroupId());
      const personal = needsPersonal ? await this.personalEssential.ensure() : undefined;
      if (this.editingGroupId()) {
        const selectedId = this.editingGroupId()!;
        const groupId = personal && !selectedId.startsWith(`personal-essential-${personal.userId}-`)
          ? this.personalEssential.groupId(personal.userId, selectedId) : selectedId;
        const existing = this.store.trainingGroup(groupId);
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
      if (personal) await this.openPersonalCatalog(personal.catalog.id);
      this.editingGroupId.set(null);
      this.groupName.set('');
      this.groupRegions.set('');
      this.error.set('');
    } catch (error) {
      console.error('Não foi possível salvar o grupo.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível salvar o grupo. Tente novamente.');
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
      const needsPersonal = this.catalogId() === essencialCatalogId ||
        (existing && essencialExercises.some(item => item.id === existing.id));
      const personal = needsPersonal ? await this.personalEssential.ensure() : undefined;
      const selectedGroup = this.selectedTrainingGroup();
      const groupId = personal && (this.catalogGroups().some(group => group.id === selectedGroup) ||
        essencialGroups.some(group => group.id === selectedGroup))
        ? this.personalEssential.groupId(personal.userId, selectedGroup) : selectedGroup;
      if (existing) {
        const exerciseId = personal && !existing.id.startsWith(`personal-essential-${personal.userId}-`)
          ? this.personalEssential.exerciseId(personal.userId, existing.id) : existing.id;
        const target = personal ? this.store.exercise(exerciseId) : existing;
        if (!target || (personal && !personal.catalog.exerciseIds.includes(exerciseId))) {
          throw new Error('Este exercício não está na sua cópia pessoal. Edite sua cópia diretamente.');
        }
        await this.store.saveExercise({
          ...target,
          name: this.name().trim(),
          muscleGroups: [...this.selectedMuscles()],
          movement: this.movement(),
          equipment: this.equipment().trim() || undefined,
          trainingGroupIds: [groupId],
          targetRegions: [...this.selectedTargets()],
          equipmentCategory: this.equipmentCategory() || undefined,
          imageDataUrl: this.imageDataUrl(),
          custom: true
        }, { catalogId: personal?.catalog.id ?? this.catalogId(), optional: this.optional() });
      } else {
        await this.store.addExercise(
          this.name(),
          [...this.selectedMuscles()],
          this.movement(),
          this.equipment(),
          [groupId],
          [...this.selectedTargets()],
          this.equipmentCategory() || undefined,
          personal?.catalog.id ?? this.catalogId(),
          this.imageDataUrl()
        );
      }
      if (personal) await this.openPersonalCatalog(personal.catalog.id);
    } catch (error) {
      console.error('Não foi possível salvar o exercício.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível salvar o exercício. Tente novamente.');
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
    const userId = this.sync.userId();
    if (this.catalogId() === essencialCatalogId && userId !== null) {
      const personalId = `catalog-frango-essencial-user-${userId}`;
      const personal = this.store.catalogs().find(item => item.id === personalId);
      const copyId = this.personalEssential.exerciseId(userId, exercise.id);
      const copy = personal?.exerciseIds.includes(copyId) ? this.store.exercise(copyId) : undefined;
      if (copy && personal) exercise = copy;
    }
    this.editingExercise.set(exercise);
    const ownerCatalog = this.catalog()?.exerciseIds.includes(exercise.id) ? this.catalog() :
      this.store.catalogs().find(item => item.exerciseIds.includes(exercise.id));
    this.optional.set(ownerCatalog?.optionalExerciseIds?.includes(exercise.id) ?? false);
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

  private async openPersonalCatalog(id: string): Promise<void> {
    if (!await this.router.navigate(['/library', id])) throw new Error('Não foi possível abrir sua cópia pessoal.');
    this.catalogId.set(id);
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
