import { inject, Injectable } from '@angular/core';
import { getDatabase } from './database';
import { catalogSyncChange, Exercise, ExerciseCatalog, TrainingGroup } from './models';
import { WorkoutStore } from './workout-store.service';

export interface SharedCatalogContent {
  catalog: Pick<ExerciseCatalog, 'id' | 'name' | 'gymNames' | 'exerciseIds' | 'optionalExerciseIds'>;
  exercises: Exercise[];
  groups: TrainingGroup[];
}

export interface SharedCatalog {
  id: string;
  active: boolean;
  ownerId: number;
  ownerName: string;
  content: SharedCatalogContent;
}

export interface SharedCatalogSummary {
  id: string;
  ownerId: number;
  ownerName: string;
  name: string;
  gymNames: string[];
  exerciseCount: number;
}

@Injectable({ providedIn: 'root' })
export class CatalogShareService {
  private readonly store = inject(WorkoutStore);
  private previousRefresh: Promise<void> = Promise.resolve();

  async discover(): Promise<SharedCatalogSummary[]> {
    return this.get<SharedCatalogSummary[]>('/api/catalog-shares/');
  }

  async getShare(id: string): Promise<SharedCatalog> {
    return this.get<SharedCatalog>(`/api/catalog-shares/${encodeURIComponent(id)}`);
  }

  async publish(catalog: ExerciseCatalog): Promise<string> {
    if (catalog.followedShareId) throw new Error('Catálogos acompanhados não podem ser publicados.');
    const response = await this.send('/api/catalog-shares/', 'POST', await this.content(catalog.id));
    const result = await response.json() as { id: string };
    if (typeof result.id !== 'string' || !result.id) throw new Error('O servidor não retornou o link do catálogo.');
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'syncQueue'], 'readwrite');
    const current = await tx.objectStore('catalogs').get(catalog.id);
    if (!current || current.followedShareId || (current.publishedShareId && current.publishedShareId !== result.id)) {
      await tx.done;
      throw new Error('O catálogo mudou durante o compartilhamento. Sincronize novamente.');
    }
    if (!current.publishedShareId) {
      const updated = { ...current, publishedShareId: result.id };
      const queue = tx.objectStore('syncQueue');
      await tx.objectStore('catalogs').put(updated);
      await queue.put(catalogSyncChange(updated, current, await queue.get(`catalog:${current.id}`)));
    }
    await tx.done;
    await this.store.refresh();
    this.store.revision.update(value => value + 1);
    return result.id;
  }

  async unpublish(catalog: ExerciseCatalog): Promise<void> {
    if (!catalog.publishedShareId) throw new Error('Este catálogo não está publicado.');
    await this.send(`/api/catalog-shares/${encodeURIComponent(catalog.publishedShareId)}`, 'DELETE');
    const { publishedShareId: _, ...local } = catalog;
    await this.store.saveCatalog(local);
  }

  async follow(id: string): Promise<void> {
    await this.send(`/api/catalog-shares/${encodeURIComponent(id)}/follow`, 'POST');
    await this.refreshSubscriptions();
  }

  async publishChanges(): Promise<void> {
    const db = await getDatabase();
    const failures: string[] = [];
    for (const catalog of await db.getAll('catalogs')) {
      if (catalog.followedShareId) continue;
      try {
        if (!catalog.publishedShareId) {
          await this.publish(catalog);
        } else {
          await this.send(
            `/api/catalog-shares/${encodeURIComponent(catalog.publishedShareId)}`,
            'PUT',
            await this.content(catalog.id)
          );
        }
      } catch (error) {
        failures.push(`${catalog.name}: ${error instanceof Error ? error.message : 'Erro ao compartilhar.'}`);
      }
    }
    if (failures.length) throw new Error(`Não foi possível compartilhar: ${failures.join(' ')}`);
  }

  async refreshSubscriptions(): Promise<void> {
    const previous = this.previousRefresh;
    let release!: () => void;
    this.previousRefresh = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try {
      const subscriptions = await this.get<(Omit<SharedCatalog, 'content'> & { content: SharedCatalogContent | null })[]>(
        '/api/catalog-shares/subscriptions'
      );
      for (const share of subscriptions) {
        if (!share.active) {
          await this.removeUnpublished(share.id);
        } else {
          if (!share.content) throw new Error('O catálogo acompanhado não contém exercícios.');
          await this.materialize({ ...share, content: share.content });
        }
      }
    } finally {
      release();
    }
  }

  private async removeUnpublished(shareId: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups', 'workouts', 'syncQueue'], 'readwrite');
    const catalogId = `followed-${shareId}`;
    const catalog = await tx.objectStore('catalogs').get(catalogId);
    if (catalog && catalog.followedShareId !== shareId) {
      await tx.done;
      return;
    }
    let changed = !!catalog;
    await tx.objectStore('catalogs').delete(catalogId);
    await tx.objectStore('syncQueue').delete(`catalog:${catalogId}`);
    for (const exercise of await tx.objectStore('exercises').getAll()) {
      if (exercise.followedShareId !== shareId) continue;
      changed = true;
      await tx.objectStore('exercises').delete(exercise.id);
      await tx.objectStore('syncQueue').delete(`exercise:${exercise.id}`);
    }
    for (const group of await tx.objectStore('trainingGroups').getAll()) {
      if (group.followedShareId !== shareId) continue;
      changed = true;
      await tx.objectStore('trainingGroups').delete(group.id);
      await tx.objectStore('syncQueue').delete(`training-group:${group.id}`);
    }
    for (const workout of await tx.objectStore('workouts').getAll()) {
      if (workout.catalogId !== catalogId) continue;
      changed = true;
      await tx.objectStore('workouts').delete(workout.id);
      await tx.objectStore('syncQueue').delete(`workout:${workout.id}`);
    }
    await tx.done;
    if (changed) {
      await this.store.refresh();
      this.store.revision.update(value => value + 1);
    }
  }

  private async content(id: string): Promise<SharedCatalogContent> {
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups'], 'readonly');
    const catalog = await tx.objectStore('catalogs').get(id);
    if (!catalog) throw new Error('Catálogo não encontrado.');
    const exercises: Exercise[] = [];
    for (const exerciseId of catalog.exerciseIds) {
      const exercise = await tx.objectStore('exercises').get(exerciseId);
      if (!exercise) throw new Error('Um exercício do catálogo não foi encontrado.');
      const { followedShareId: _, ...copy } = exercise;
      exercises.push(copy);
    }
    const groups: TrainingGroup[] = [];
    for (const groupId of new Set(exercises.flatMap(exercise => exercise.trainingGroupIds ?? []))) {
      const group = await tx.objectStore('trainingGroups').get(groupId);
      if (!group) throw new Error('Um grupo do catálogo não foi encontrado.');
      const { followedShareId: _, ...copy } = group;
      groups.push(copy);
    }
    await tx.done;
    return {
      catalog: {
        id: catalog.id, name: catalog.name, gymNames: catalog.gymNames, exerciseIds: catalog.exerciseIds,
        ...(catalog.optionalExerciseIds ? { optionalExerciseIds: catalog.optionalExerciseIds } : {})
      },
      exercises, groups
    };
  }

  private async materialize(share: SharedCatalog): Promise<ExerciseCatalog> {
    const source = share.content;
    const groupIds = new Map<string, string>();
    const exerciseIds = new Map<string, string>();
    for (const group of source.groups) {
      groupIds.set(group.id, await this.followId('group', share.id, group.id));
    }
    for (const exercise of source.exercises) {
      exerciseIds.set(exercise.id, await this.followId('exercise', share.id, exercise.id));
    }
    const catalogId = `followed-${share.id}`;
    const groups: TrainingGroup[] = source.groups.map(group => ({
      ...group, id: groupIds.get(group.id)!, custom: true,
      followedShareId: share.id
    }));
    const exercises: Exercise[] = source.exercises.map(exercise => ({
      ...exercise, id: exerciseIds.get(exercise.id)!, custom: true,
      trainingGroupIds: exercise.trainingGroupIds?.map(id => {
        const mapped = groupIds.get(id);
        if (!mapped) throw new Error('O catálogo contém um grupo desconhecido.');
        return mapped;
      }),
      followedShareId: share.id
    }));
    const mappedExerciseIds = source.catalog.exerciseIds.map(id => {
      const mapped = exerciseIds.get(id);
      if (!mapped) throw new Error('O catálogo contém um exercício desconhecido.');
      return mapped;
    });

    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'exercises', 'trainingGroups', 'workouts', 'syncQueue'], 'readwrite');
    const existing = await tx.objectStore('catalogs').get(catalogId);
    if (existing?.detachedShareId === share.id) {
      await tx.done;
      return existing;
    }
    if (existing && existing.followedShareId !== share.id) {
      await tx.done;
      throw new Error('Não foi possível atualizar o catálogo acompanhado.');
    }
    const now = new Date().toISOString();
    const catalog: ExerciseCatalog = {
      id: catalogId, name: source.catalog.name,
      gymNames: source.catalog.gymNames, exerciseIds: mappedExerciseIds,
      order: existing?.order ?? this.store.catalogs().length, createdAt: existing?.createdAt ?? now,
      followedShareId: share.id, followedOwnerName: share.ownerName
    };
    if (source.catalog.optionalExerciseIds?.length) {
      catalog.optionalExerciseIds = source.catalog.optionalExerciseIds.map(id => {
        const mapped = exerciseIds.get(id);
        if (!mapped) throw new Error('O catálogo contém um exercício opcional desconhecido.');
        return mapped;
      });
    }
    const queue = tx.objectStore('syncQueue');
    const oldExercises = new Map<string, Exercise>();
    let dataChanged = false;
    for (const exercise of exercises) {
      const previous = await tx.objectStore('exercises').get(exercise.id);
      if (JSON.stringify(previous) === JSON.stringify(exercise)) continue;
      dataChanged = true;
      if (previous) oldExercises.set(exercise.id, previous);
      await tx.objectStore('exercises').put(exercise);
      const pending = await queue.get(`exercise:${exercise.id}`);
      if (pending) {
        await queue.put({
          id: `exercise:${exercise.id}`, type: 'exercise', entityId: exercise.id,
          createdAt: now, attempts: 0, changeId: crypto.randomUUID(),
          previousExercise: pending ? pending.previousExercise : previous ?? null
        });
      }
    }
    for (const group of groups) {
      const previous = await tx.objectStore('trainingGroups').get(group.id);
      if (JSON.stringify(previous) === JSON.stringify(group)) continue;
      dataChanged = true;
      await tx.objectStore('trainingGroups').put(group);
      const pending = await queue.get(`training-group:${group.id}`);
      if (pending) {
        await queue.put({
          id: `training-group:${group.id}`, type: 'training-group', entityId: group.id,
          createdAt: now, attempts: 0, changeId: crypto.randomUUID()
        });
      }
    }
    if (oldExercises.size) {
      for (const workout of await tx.objectStore('workouts').getAll()) {
        let changed = false;
        const entries = workout.exercises.map(entry => {
          const previous = oldExercises.get(entry.exerciseId);
          if (!previous || entry.exerciseSnapshot) return entry;
          changed = true;
          return { ...entry, exerciseSnapshot: structuredClone(previous) };
        });
        if (changed) {
          await tx.objectStore('workouts').put({ ...workout, exercises: entries });
          await queue.put({
            id: `workout:${workout.id}`, type: 'workout', entityId: workout.id,
            createdAt: now, attempts: 0, changeId: crypto.randomUUID()
          });
        }
      }
    }
    if (JSON.stringify(existing) !== JSON.stringify(catalog)) {
      dataChanged = true;
      await tx.objectStore('catalogs').put(catalog);
      const pending = await queue.get(`catalog:${catalog.id}`);
      if (pending) {
        await queue.put(catalogSyncChange(catalog, existing?.followedShareId ? null : existing ?? null, pending));
      }
    }
    await tx.done;
    if (dataChanged) {
      await this.store.refresh();
      this.store.revision.update(value => value + 1);
    }
    return catalog;
  }

  private async followId(kind: string, shareId: string, sourceId: string): Promise<string> {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourceId));
    const hash = [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `followed-${kind}-${shareId}-${hash}`;
  }

  private async get<T>(path: string): Promise<T> {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Não foi possível acessar o catálogo (${response.status}).`);
    return response.json() as Promise<T>;
  }

  private async send(path: string, method: string, body?: SharedCatalogContent): Promise<Response> {
    const json = body ? JSON.stringify(body) : undefined;
    if (json && new Blob([json]).size > 8 * 1024 * 1024) {
      throw new Error('O catálogo é grande demais para compartilhar. Reduza o tamanho das imagens.');
    }
    const response = await fetch(path, {
      method,
      ...(json ? { headers: { 'Content-Type': 'application/json' }, body: json } : {})
    });
    if (!response.ok) {
      if (response.status === 413) throw new Error('O catálogo é grande demais para compartilhar.');
      if (response.status === 409) throw new Error('O catálogo foi alterado ou despublicado. Sincronize a conta antes de tentar novamente.');
      throw new Error(`Não foi possível compartilhar o catálogo (${response.status}).`);
    }
    return response;
  }
}
