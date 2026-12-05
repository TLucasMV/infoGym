import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Exercise, MuscleGroup, muscleGroups } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { equipmentCategoryLabel, muscleLabel } from '../../core/labels';

@Component({
  selector: 'app-library',
  imports: [CommonModule, FormsModule],
  templateUrl: './library.html',
  styleUrl: './library.scss'
})
export class LibraryPage {
  readonly store = inject(WorkoutStore);
  readonly muscles = muscleGroups;
  readonly query = signal('');
  readonly muscleFilter = signal<MuscleGroup | ''>('');
  readonly groupFilter = signal('');
  readonly adding = signal(false);
  readonly name = signal('');
  readonly movement = signal<Exercise['movement']>('push');
  readonly equipment = signal('');
  readonly equipmentCategory = signal<Exercise['equipmentCategory'] | ''>('');
  readonly equipmentLabel = equipmentCategoryLabel;
  readonly selectedMuscles = signal<Set<MuscleGroup>>(new Set());
  readonly selectedTrainingGroup = signal('');
  readonly selectedTargets = signal<Set<string>>(new Set());
  readonly error = signal('');
  readonly managingGroups = signal(false);
  readonly editingGroupId = signal<string | null>(null);
  readonly groupName = signal('');
  readonly groupRegions = signal('');

  readonly filteredExercises = computed(() => {
    const query = this.query().trim().toLowerCase();
    const muscle = this.muscleFilter();
    const group = this.groupFilter();
    return this.store.selectableExercises().filter((exercise) => {
      const queryMatches = !query || exercise.name.toLowerCase().includes(query);
      const muscleMatches = !muscle || exercise.muscleGroups.includes(muscle);
      const groupMatches = !group || exercise.trainingGroupIds?.includes(group);
      return queryMatches && muscleMatches && groupMatches;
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
    const regions = this.groupRegions()
      .split(',')
      .map((region) => region.trim())
      .filter(Boolean);
    if (!this.groupName().trim() || !regions.length) {
      this.error.set('Informe o nome do grupo e pelo menos uma região.');
      return;
    }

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
  }

  async saveExercise(): Promise<void> {
    this.error.set('');
    if (
      !this.name().trim() ||
      this.selectedMuscles().size === 0 ||
      !this.selectedTrainingGroup()
    ) {
      this.error.set('Adicione nome, grupo principal e pelo menos um músculo.');
      return;
    }
    await this.store.addExercise(
      this.name(),
      [...this.selectedMuscles()],
      this.movement(),
      this.equipment(),
      [this.selectedTrainingGroup()],
      [...this.selectedTargets()],
      this.equipmentCategory() || undefined
    );
    this.name.set('');
    this.equipment.set('');
    this.equipmentCategory.set('');
    this.selectedMuscles.set(new Set());
    this.selectedTrainingGroup.set('');
    this.selectedTargets.set(new Set());
    this.adding.set(false);
  }

  prettyMuscle(muscle: string): string {
    return muscleLabel(muscle);
  }
}
