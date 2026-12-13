import { inject, Injectable } from '@angular/core';
import { getDatabase } from './database';
import { catalogSyncChange, Exercise, ExerciseCatalog, TrainingGroup } from './models';
import { SyncService } from './sync.service';
import { essencialCatalogId, WorkoutStore } from './workout-store.service';

@Injectable({ providedIn: 'root' })
export class PersonalEssentialService {
  private readonly sync = inject(SyncService);
  private readonly store = inject(WorkoutStore);

  exerciseId(userId: number, sourceId: string): string {
    return `personal-essential-${userId}-${sourceId}`;
  }

  groupId(userId: number, sourceId: string): string {
    return `personal-essential-${userId}-${sourceId}`;
  }

  async ensure(): Promise<{ catalog: ExerciseCatalog; userId: number }> {
    const userId = this.sync.userId();
    const name = this.sync.userName()?.trim();
    if (userId === null || !name) throw new Error('Entre na sua conta para personalizar o Frango Essencial.');
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups', 'syncQueue'], 'readwrite');
    const catalogs = tx.objectStore('catalogs');
    const exercises = tx.objectStore('exercises');
    const groups = tx.objectStore('trainingGroups');
    const queue = tx.objectStore('syncQueue');
    const source = await catalogs.get(essencialCatalogId);
    if (!source || source.followedShareId) {
      await tx.done;
      throw new Error('Não foi possível encontrar o Frango Essencial.');
    }
    const personalId = `catalog-frango-essencial-user-${userId}`;
    const existing = await catalogs.get(personalId);
    const allCatalogs = await catalogs.getAll();
    const firstOrder = Math.min(0, ...allCatalogs.filter(item => item.id !== personalId).map(item => item.order)) - 1;
    if (existing) {
      if (existing.followedShareId) {
        await tx.done;
        throw new Error('A cópia pessoal não pode ser editada.');
      }
      if (allCatalogs.some(item => item.id !== existing.id && item.order <= existing.order)) {
        const updated = { ...existing, order: firstOrder };
        await catalogs.put(updated);
        await queue.put(catalogSyncChange(updated, existing, await queue.get(`catalog:${existing.id}`)));
        await tx.done;
        await this.store.refresh();
        this.store.revision.update(value => value + 1);
        return { catalog: updated, userId };
      }
      await tx.done;
      return { catalog: existing, userId };
    }
    const originals = (await Promise.all(source.exerciseIds.map(id => exercises.get(id))))
      .filter((item): item is Exercise => !!item);
    if (originals.length !== source.exerciseIds.length) {
      await tx.done;
      throw new Error('Não foi possível encontrar todos os exercícios do Frango Essencial.');
    }
    const groupIds = new Set(originals.flatMap(item => item.trainingGroupIds ?? []));
    const sourceGroups = (await Promise.all([...groupIds].map(id => groups.get(id))))
      .filter((item): item is TrainingGroup => !!item);
    if (sourceGroups.length !== groupIds.size || sourceGroups.some(item => item.followedShareId) ||
        originals.some(item => item.followedShareId)) {
      await tx.done;
      throw new Error('Não foi possível copiar o Frango Essencial com segurança.');
    }
    for (const id of groupIds) {
      const copyId = this.groupId(userId, id);
      if (await groups.get(copyId)) {
        await tx.done;
        throw new Error('Não foi possível copiar os grupos do Frango Essencial com segurança.');
      }
    }
    for (const original of originals) {
      if (await exercises.get(this.exerciseId(userId, original.id))) {
        await tx.done;
        throw new Error('Uma cópia do exercício já existe. Sincronize antes de continuar.');
      }
    }
    for (const original of sourceGroups) {
      const copyId = this.groupId(userId, original.id);
      const copy = { ...original, id: copyId, custom: true };
      await groups.put(copy);
      await queue.put({
        id: `training-group:${copyId}`, type: 'training-group', entityId: copyId,
        createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(), essentialGroupCreate: true
      });
    }
    for (const original of originals) {
      const copyId = this.exerciseId(userId, original.id);
      const copy = {
        ...original, id: copyId, custom: true,
        trainingGroupIds: original.trainingGroupIds?.map(id => this.groupId(userId, id))
      };
      await exercises.put(copy);
      await queue.put({
        id: `exercise:${copyId}`, type: 'exercise', entityId: copyId,
        createdAt: new Date().toISOString(), attempts: 0, changeId: crypto.randomUUID(), previousExercise: null
      });
    }
    const personal: ExerciseCatalog = {
      id: personalId, name: `Frango Essencial: ${name}`, gymNames: [...source.gymNames],
      exerciseIds: source.exerciseIds.map(id => this.exerciseId(userId, id)),
      order: firstOrder, createdAt: new Date().toISOString()
    };
    if (source.optionalExerciseIds?.length) {
      personal.optionalExerciseIds = source.optionalExerciseIds.map(id => this.exerciseId(userId, id));
    }
    await catalogs.put(personal);
    await queue.put(catalogSyncChange(personal, null));
    await tx.done;
    await this.store.refresh();
    this.store.revision.update(value => value + 1);
    return { catalog: personal, userId };
  }
}
