import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { getDatabase } from './database';
import { catalogSyncChange, Exercise, ExerciseCatalog, Gym, muscleGroups, StoredImage, SyncQueueItem, TrainingGroup, Workout } from './models';
import { defaultCatalogId, WorkoutStore } from './workout-store.service';
import { CatalogShareService } from './catalog-share.service';

export type SyncState = 'disabled' | 'offline' | 'local' | 'syncing' | 'synced' | 'error';

interface AuthConfig {
  googleEnabled: boolean;
}

interface CurrentUser {
  id: number;
  name: string;
  email?: string;
  pictureUrl?: string;
}

interface SyncRecord {
  kind: SyncQueueItem['type'];
  entityId: string;
  updatedAt: string;
  deleted: boolean;
  payload: Record<string, unknown>;
}

interface ExerciseConflictReview {
  local: Exercise;
  remote: Exercise | null;
  remoteUpdatedAt: string | null;
  queued: SyncQueueItem;
}

interface CatalogConflictReview {
  local: ExerciseCatalog;
  original?: ExerciseCatalog;
  remote: ExerciseCatalog | null;
  remoteUpdatedAt: string | null;
  queued: SyncQueueItem;
}

function isCatalog(value: Record<string, unknown>, id: string): value is ExerciseCatalog & Record<string, unknown> {
  const strings = (item: unknown): item is string[] =>
    Array.isArray(item) && item.every(part => typeof part === 'string');
  return value['id'] === id && typeof value['name'] === 'string' &&
    strings(value['gymNames']) && strings(value['exerciseIds']) &&
    (value['optionalExerciseIds'] === undefined || strings(value['optionalExerciseIds'])) &&
    typeof value['order'] === 'number' && typeof value['createdAt'] === 'string' &&
    (value['publishedShareId'] === undefined || typeof value['publishedShareId'] === 'string') &&
    (value['followedShareId'] === undefined || typeof value['followedShareId'] === 'string') &&
    (value['followedOwnerName'] === undefined || typeof value['followedOwnerName'] === 'string') &&
    (value['detachedShareId'] === undefined || typeof value['detachedShareId'] === 'string');
}

function isExercise(value: Record<string, unknown>, id: string): value is Exercise & Record<string, unknown> {
  const strings = (item: unknown): item is string[] =>
    Array.isArray(item) && item.every(part => typeof part === 'string');
  const optionalString = (item: unknown) => item === undefined || typeof item === 'string';
  return value['id'] === id && typeof value['name'] === 'string' &&
    strings(value['muscleGroups']) && value['muscleGroups'].every(group => muscleGroups.some(item => item === group)) &&
    (value['movement'] === 'push' || value['movement'] === 'pull' ||
     value['movement'] === 'legs' || value['movement'] === 'core' || value['movement'] === 'unclassified') &&
    (value['trainingGroupIds'] === undefined || strings(value['trainingGroupIds'])) &&
    (value['targetRegions'] === undefined || strings(value['targetRegions'])) &&
    optionalString(value['equipment']) && optionalString(value['imageDataUrl']) &&
    optionalString(value['followedShareId']) &&
    (value['equipmentCategory'] === undefined || value['equipmentCategory'] === 'machine' ||
     value['equipmentCategory'] === 'free' || value['equipmentCategory'] === 'bodyweight') &&
    (value['custom'] === undefined || typeof value['custom'] === 'boolean');
}

type StoreName = 'gyms' | 'exercises' | 'trainingGroups' | 'workouts' | 'images' | 'catalogs';

const storeByKind: Record<SyncQueueItem['type'], StoreName> = {
  gym: 'gyms',
  catalog: 'catalogs',
  exercise: 'exercises',
  'training-group': 'trainingGroups',
  workout: 'workouts',
  image: 'images'
};

@Injectable({ providedIn: 'root' })
export class SyncService {
  readonly online = signal(navigator.onLine);
  readonly initializing = signal(true);
  readonly state = signal<SyncState>('local');
  readonly userName = signal<string | null>(null);
  readonly userId = signal<number | null>(null);
  readonly queuedCount = signal(0);
  readonly error = signal<string | null>(null);
  readonly exerciseConflictId = signal<string | null>(null);
  readonly exerciseConflictReview = signal<ExerciseConflictReview | null>(null);
  readonly catalogConflict = signal(false);
  readonly catalogConflictId = signal<string | null>(null);
  readonly catalogConflictReview = signal<CatalogConflictReview | null>(null);
  configured = false;

  private readonly store = inject(WorkoutStore);
  private readonly shares = inject(CatalogShareService);
  private syncing = false;
  private resolving = false;
  private listenersRegistered = false;
  private authInitializing = false;
  private reconnectDuringInitialization = false;
  private retryTimer: number | null = null;
  private retryDelay = 5000;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearRetry());
  }

  async initialize(): Promise<void> {
    if (this.authInitializing) return;
    this.authInitializing = true;
    this.clearRetry();
    if (!this.listenersRegistered) {
      this.listenersRegistered = true;
      window.addEventListener('online', () => {
        this.online.set(true);
        if (this.authInitializing) this.reconnectDuringInitialization = true;
        else if (this.configured) void this.syncNow();
        else void this.initialize();
      });
      window.addEventListener('offline', () => {
        this.online.set(false);
        this.clearRetry();
        if (this.configured) {
          this.state.set('offline');
        }
      });
    }

    this.initializing.set(true);
    this.error.set(null);
    try {
      await this.refreshQueueCount();
      if (!this.online()) {
        this.state.set('offline');
        return;
      }
      const response = await fetch('/auth/config', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Não foi possível verificar a configuração da conta (${response.status}).`);
      }
      const config = await response.json() as AuthConfig;
      this.configured = config.googleEnabled;
      if (!this.configured) {
        this.state.set('disabled');
        return;
      }

      const current = await fetch('/api/me', { cache: 'no-store' });
      if (current.status === 401) {
        this.userId.set(null);
        this.userName.set(null);
        this.state.set('local');
        return;
      }
      if (!current.ok) {
        throw new Error(`Não foi possível verificar a conta (${current.status}).`);
      }

      const user = await current.json() as CurrentUser;
      this.userId.set(user.id);
      this.userName.set(user.name || user.email || 'Conta Google');
      this.state.set(this.online() ? 'synced' : 'offline');
      if (this.online()) {
        await this.syncNow();
      }
    } catch (error) {
      this.configured = false;
      this.state.set('error');
      this.error.set(this.messageOf(error));
      this.scheduleRetry();
    } finally {
      this.authInitializing = false;
      this.initializing.set(false);
      if (this.state() !== 'error') this.retryDelay = 5000;
      if (this.reconnectDuringInitialization) {
        this.reconnectDuringInitialization = false;
        if (this.online()) {
          if (this.configured) void this.syncNow();
          else void this.initialize();
        }
      }
    }
  }

  async signInWithGoogle(returnUrl = window.location.pathname): Promise<void> {
    if (!this.configured) {
      throw new Error('O login do Google ainda não está configurado no servidor.');
    }
    if (!this.online()) {
      throw new Error('É necessário estar conectado à internet para entrar.');
    }

    window.location.assign(`/auth/login?returnUrl=${encodeURIComponent(returnUrl)}`);
  }

  async signOut(): Promise<void> {
    const response = await fetch('/auth/logout', { method: 'POST' });
    if (!response.ok) {
      throw new Error(`Não foi possível sair da conta (${response.status}).`);
    }
    this.clearRetry();
    this.retryDelay = 5000;
    this.userName.set(null);
    this.userId.set(null);
    this.state.set('local');
  }

  async refreshQueueCount(): Promise<void> {
    const db = await getDatabase();
    this.queuedCount.set(await db.count('syncQueue'));
  }

  async syncNow(): Promise<void> {
    await this.refreshQueueCount();
    if (this.syncing || this.resolving || !this.online() || !this.configured || !this.userName()) {
      if (!this.online() && this.configured) {
        this.state.set('offline');
      }
      return;
    }

    this.clearRetry();
    this.syncing = true;
    this.state.set('syncing');
    this.error.set(null);
    this.exerciseConflictId.set(null);
    this.exerciseConflictReview.set(null);
    this.catalogConflict.set(false);
    this.catalogConflictId.set(null);
    this.catalogConflictReview.set(null);
    try {
      const db = await getDatabase();
      await this.shares.refreshSubscriptions();
      await this.store.snapshotLegacyWorkouts();
      const legacyCatalog = await this.store.legacyCatalogBeforeSync();
      if (legacyCatalog && await db.get('syncQueue', `catalog:${defaultCatalogId}`)) {
        const response = await fetch('/api/sync', { cache: 'no-store' });
        await this.requireOk(response, 'verificar o catálogo');
        const records = await response.json() as SyncRecord[];
        if (records.some(record => record.kind === 'catalog' &&
          record.entityId === defaultCatalogId && !record.deleted)) {
          this.catalogConflict.set(true);
          this.catalogConflictId.set(defaultCatalogId);
          throw new Error('O catálogo antigo também foi alterado em outro aparelho. A sincronização foi interrompida para preservar as duas versões.');
        }
      }
      let queue: SyncQueueItem[];
      while ((queue = await db.getAll('syncQueue')).length) {
        queue.sort((a, b) => Number(!!b.essentialGroupCreate) - Number(!!a.essentialGroupCreate));
        for (const item of queue) {
          const uploadedRevision = await this.uploadItem(item);
          const transaction = db.transaction('syncQueue', 'readwrite');
          const current = await transaction.store.get(item.id);
          if (current && current.changeId === item.changeId) {
            await transaction.store.delete(item.id);
          } else if (current && uploadedRevision && !current.deleted) {
            await transaction.store.put({ ...current, ...uploadedRevision });
          }
          await transaction.done;
        }
      }

      const remoteHasDefault = await this.downloadRemoteRecords();
      await this.store.migrateEssentialAnimations(`frango-essencial-animations-v2-user-${this.userId()}`);
      await this.store.migrateEssentialGroups(`frango-essencial-groups-v2-user-${this.userId()}`);
      await this.store.migrateEssentialV3(`frango-essencial-v3-user-${this.userId()}`);
      await this.store.snapshotLegacyWorkouts();
      await this.store.refresh();
      await this.store.migrateLegacyCatalog(legacyCatalog, remoteHasDefault);
      await this.store.refresh();
      await this.refreshQueueCount();
      if (!this.queuedCount()) await this.shares.publishChanges();
      await this.shares.refreshSubscriptions();
      await this.refreshQueueCount();
      this.state.set('synced');
      this.retryDelay = 5000;
    } catch (error) {
      this.state.set('error');
      this.error.set(this.messageOf(error));
      this.scheduleRetry();
    } finally {
      this.syncing = false;
      if (this.state() === 'synced' && this.queuedCount()) {
        void this.syncNow();
      }
    }
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer !== null || !this.online() || this.exerciseConflictId() || this.catalogConflict()) return;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (!this.online()) return;
      if (!this.configured) void this.initialize();
      else if (this.userName()) void this.syncNow();
    }, this.retryDelay);
    this.retryDelay = Math.min(this.retryDelay * 2, 60000);
  }

  private async uploadItem(item: SyncQueueItem): Promise<Pick<SyncQueueItem, 'previousExercise' | 'previousCatalog'> | undefined> {
    const resource = `/api/sync/${item.type}/${encodeURIComponent(item.entityId)}`;
    if (item.deleted) {
      await this.requireOk(fetch(resource, { method: 'DELETE' }), 'excluir');
      return undefined;
    }

    const db = await getDatabase();
    if (item.type === 'image') {
      const image = await db.get('images', item.entityId);
      if (!image) {
        throw new Error('Uma imagem pendente não foi encontrada no dispositivo.');
      }
      await this.requireOk(
        fetch(`/api/images/${encodeURIComponent(image.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': image.mimeType },
          body: image.blob
        }),
        'enviar a imagem'
      );
      await this.requireOk(
        fetch(resource, {
          method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.imageMetadata(image))
        }),
        'sincronizar a imagem'
      );
      return undefined;
    }

    if (item.type === 'exercise') {
      const exercise = await db.get('exercises', item.entityId);
      if (!exercise) throw new Error('Um exercício pendente não foi encontrado no dispositivo.');
      if (item.previousExercise === undefined) {
        this.exerciseConflictId.set(item.entityId);
        throw new Error('Uma alteração antiga de exercício precisa ser revisada antes de sincronizar, para proteger o histórico.');
      }
      const response = await fetch(resource, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-InfoGym-Exercise-Revision': '2' },
        body: JSON.stringify({ entity: exercise, previous: item.previousExercise })
      });
      if (response.status === 409) {
        this.exerciseConflictId.set(item.entityId);
        throw new Error('Este exercício foi alterado em outro dispositivo. Sincronização interrompida para proteger o histórico.');
      }
      await this.requireOk(response, 'sincronizar o exercício');
      return { previousExercise: exercise };
    }

    if (item.type === 'catalog') {
      const catalog = await db.get('catalogs', item.entityId);
      if (!catalog) throw new Error('Um catálogo pendente não foi encontrado no dispositivo.');
      const response = await fetch(resource, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-InfoGym-Catalog-Revision': '2' },
        body: JSON.stringify({ entity: catalog, previous: item.previousCatalog ?? null })
      });
      if (response.status === 409) {
        this.catalogConflict.set(true);
        this.catalogConflictId.set(item.entityId);
        throw new Error('Este catálogo foi alterado em outro dispositivo. Sincronização interrompida para preservar as versões.');
      }
      await this.requireOk(response, 'sincronizar o catálogo');
      return { previousCatalog: catalog };
    }

    const entity = await db.get(storeByKind[item.type], item.entityId);
    if (!entity) {
      throw new Error('Um item pendente não foi encontrado no dispositivo.');
    }
    const response = await fetch(resource, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(item.essentialGroupCreate ? { 'X-InfoGym-Training-Group-Create': '1' } : {})
      },
      body: JSON.stringify(entity)
    });
    if (item.type === 'workout' && response.status === 409) {
      await this.shares.refreshSubscriptions();
      if (!await db.get('workouts', item.entityId)) return undefined;
    }
    if (item.essentialGroupCreate && response.status === 409) {
      throw new Error('Um grupo do Frango Essencial foi alterado em outro aparelho. A sincronização foi interrompida para proteger suas alterações.');
    }
    await this.requireOk(response, 'sincronizar');
    return undefined;
  }

  async reviewExerciseConflict(): Promise<void> {
    const id = this.exerciseConflictId();
    if (!id || this.syncing) throw new Error('Sincronize novamente para identificar o exercício pendente.');
    const db = await getDatabase();
    const [local, queued] = await Promise.all([db.get('exercises', id), db.get('syncQueue', `exercise:${id}`)]);
    if (!local || !queued || queued.deleted) throw new Error('A alteração pendente não foi encontrada.');
    if (local.followedShareId) throw new Error('Este exercício pertence a um catálogo acompanhado e não pode ser alterado.');
    const remote = await this.remoteExercise(id);
    this.exerciseConflictReview.set({ local, queued, ...remote });
  }

  async reviewCatalogConflict(): Promise<void> {
    const id = this.catalogConflictId();
    if (!id || this.syncing) throw new Error('Sincronize novamente para revisar o catálogo.');
    const db = await getDatabase();
    const [local, marker, queued, remote] = await Promise.all([
      db.get('catalogs', id), db.get('metadata', 'legacy-catalog-migration'),
      db.get('syncQueue', `catalog:${id}`), this.remoteCatalog(id)
    ]);
    if (!local || !queued || queued.deleted) {
      throw new Error('O conflito do catálogo mudou. Sincronize novamente para revisá-lo.');
    }
    if (local.followedShareId) throw new Error('Este catálogo acompanhado não pode ser alterado.');
    if (local.publishedShareId && local.publishedShareId !== remote.catalog?.publishedShareId) {
      throw new Error('Este catálogo tem uma publicação que precisa ser preservada. Não alteramos nenhuma versão.');
    }
    this.catalogConflictReview.set({
      local, original: id === defaultCatalogId && marker?.pending ? marker.catalog : undefined,
      queued, remote: remote.catalog, remoteUpdatedAt: remote.updatedAt
    });
  }

  async keepBothCatalogVersions(): Promise<void> {
    const review = this.catalogConflictReview();
    if (!review || this.syncing || this.resolving) throw new Error('Revise o conflito novamente antes de continuar.');
    this.resolving = true;
    try {
      await this.preserveCatalogVersions(review);
    } finally {
      this.resolving = false;
    }
  }

  private async preserveCatalogVersions(review: CatalogConflictReview): Promise<void> {
    const latest = await this.remoteCatalog(review.local.id);
    if (latest.updatedAt !== review.remoteUpdatedAt ||
        JSON.stringify(latest.catalog) !== JSON.stringify(review.remote)) {
      this.catalogConflictReview.set(null);
      throw new Error('O catálogo da conta mudou novamente. Revise as versões atualizadas.');
    }
    await this.store.refresh();
    const local = {
      ...review.local,
      exerciseIds: [...new Set([...review.local.exerciseIds, ...(review.original?.exerciseIds ?? [])])],
      gymNames: [...new Set([...review.local.gymNames, ...(review.original?.gymNames ?? [])])]
    };
    const copy = await this.store.duplicateCatalog(local, `${local.name} - cópia deste aparelho`, local.gymNames);
    const db = await getDatabase();
    const tx = db.transaction(['catalogs', 'metadata', 'syncQueue'], 'readwrite');
    const current = await tx.objectStore('catalogs').get(review.local.id);
    const marker = await tx.objectStore('metadata').get('legacy-catalog-migration');
    const queued = await tx.objectStore('syncQueue').get(`catalog:${review.local.id}`);
    if (JSON.stringify(current) !== JSON.stringify(review.local) ||
        (review.original && JSON.stringify(marker?.catalog) !== JSON.stringify(review.original)) ||
        JSON.stringify(queued) !== JSON.stringify(review.queued)) {
      await tx.done;
      this.catalogConflictReview.set(null);
      throw new Error(`O catálogo deste aparelho mudou. A cópia "${copy.name}" foi preservada; revise novamente.`);
    }
    if (review.remote) await tx.objectStore('catalogs').put(review.remote);
    else await tx.objectStore('catalogs').delete(review.local.id);
    if (review.original) await tx.objectStore('metadata').delete('legacy-catalog-migration');
    await tx.objectStore('syncQueue').delete(`catalog:${review.local.id}`);
    await tx.done;
    this.catalogConflictReview.set(null);
    this.catalogConflict.set(false);
    this.catalogConflictId.set(null);
    await this.store.refresh();
    await this.refreshQueueCount();
  }

  private async remoteCatalog(id: string): Promise<{ catalog: ExerciseCatalog | null; updatedAt: string | null }> {
    const response = await fetch('/api/sync', { cache: 'no-store' });
    await this.requireOk(response, 'buscar o catálogo da conta');
    const records = await response.json() as SyncRecord[];
    const record = records.find(item => item.kind === 'catalog' && item.entityId === id);
    if (!record || record.deleted) return { catalog: null, updatedAt: record?.updatedAt ?? null };
    if (!isCatalog(record.payload, id) || typeof record.updatedAt !== 'string') {
      throw new Error('O catálogo da conta é inválido e não pode ser restaurado automaticamente.');
    }
    return { catalog: record.payload, updatedAt: record.updatedAt };
  }

  async keepBothExerciseVersions(): Promise<void> {
    const review = this.exerciseConflictReview();
    if (!review || this.syncing || this.resolving) throw new Error('Revise o conflito novamente antes de continuar.');
    this.resolving = true;
    try {
      await this.preserveExerciseVersions(review);
    } finally {
      this.resolving = false;
    }
  }

  private async preserveExerciseVersions(review: ExerciseConflictReview): Promise<void> {
    const latest = await this.remoteExercise(review.local.id);
    if (latest.remoteUpdatedAt !== review.remoteUpdatedAt ||
        JSON.stringify(latest.remote) !== JSON.stringify(review.remote)) {
      this.exerciseConflictReview.set(null);
      throw new Error('A versão da conta mudou novamente. Revise as versões atualizadas.');
    }
    await this.store.snapshotLegacyWorkouts();
    const db = await getDatabase();
    const tx = db.transaction(['exercises', 'catalogs', 'syncQueue'], 'readwrite');
    const exercises = tx.objectStore('exercises');
    const queue = tx.objectStore('syncQueue');
    const local = await exercises.get(review.local.id);
    const queued = await queue.get(`exercise:${review.local.id}`);
    const catalogs = await tx.objectStore('catalogs').getAll();
    if (JSON.stringify(local) !== JSON.stringify(review.local) ||
        JSON.stringify(queued) !== JSON.stringify(review.queued)) {
      await tx.done;
      this.exerciseConflictReview.set(null);
      throw new Error('A versão deste aparelho mudou. Revise as versões novamente.');
    }
    const affected = catalogs.filter(catalog => catalog.exerciseIds.includes(review.local.id));
    if (!affected.length || affected.some(catalog => catalog.followedShareId)) {
      await tx.done;
      throw new Error('Não foi possível preservar o exercício em um catálogo editável.');
    }
    const { followedShareId: _, ...copyFields } = review.local;
    const copy: Exercise = { ...copyFields, id: `exercise-${crypto.randomUUID()}`, custom: true };
    const now = new Date().toISOString();
    if (review.remote) await exercises.put(review.remote);
    else await exercises.delete(review.local.id);
    await exercises.put(copy);
    await queue.delete(`exercise:${review.local.id}`);
    await queue.put({
      id: `exercise:${copy.id}`, type: 'exercise', entityId: copy.id, previousExercise: null,
      createdAt: now, attempts: 0, changeId: crypto.randomUUID()
    });
    for (const catalog of affected) {
      const exerciseIds = catalog.exerciseIds.flatMap(id =>
        id === review.local.id ? (review.remote ? [id, copy.id] : [copy.id]) : [id]);
      const optionalExerciseIds = catalog.optionalExerciseIds?.flatMap(id =>
        id === review.local.id ? (review.remote ? [id, copy.id] : [copy.id]) : [id]);
      const updated = { ...catalog, exerciseIds, ...(optionalExerciseIds ? { optionalExerciseIds } : {}) };
      await tx.objectStore('catalogs').put(updated);
      const pending = await queue.get(`catalog:${catalog.id}`);
      await queue.put(catalogSyncChange(updated, catalog, pending));
    }
    await tx.done;
    this.exerciseConflictReview.set(null);
    this.exerciseConflictId.set(null);
    await this.store.refresh();
    this.store.revision.update(value => value + 1);
    await this.refreshQueueCount();
  }

  private async remoteExercise(id: string): Promise<{ remote: Exercise | null; remoteUpdatedAt: string | null }> {
    const response = await fetch('/api/sync', { cache: 'no-store' });
    await this.requireOk(response, 'buscar a versão da conta');
    const records = await response.json() as SyncRecord[];
    const record = records.find(item => item.kind === 'exercise' && item.entityId === id);
    if (!record || record.deleted) return { remote: null, remoteUpdatedAt: record?.updatedAt ?? null };
    if (!isExercise(record.payload, id) || typeof record.updatedAt !== 'string') {
      throw new Error('A versão da conta é inválida e não pode ser restaurada automaticamente.');
    }
    return { remote: record.payload, remoteUpdatedAt: record.updatedAt };
  }

  private async downloadRemoteRecords(): Promise<boolean> {
    const response = await fetch('/api/sync', { cache: 'no-store' });
    await this.requireOk(response, 'buscar os dados');
    const records = await response.json() as SyncRecord[];
    const db = await getDatabase();

    for (const record of records) {
      const store = storeByKind[record.kind];
      if (!store) {
        throw new Error('O servidor retornou um tipo de item desconhecido.');
      }
      let image: StoredImage | undefined;
      if (!record.deleted && record.kind === 'image') {
        const imageResponse = await fetch(`/api/images/${encodeURIComponent(record.entityId)}`);
        await this.requireOk(imageResponse, 'baixar a imagem');
        const payload = record.payload as unknown as Omit<StoredImage, 'blob'>;
        image = {
          ...payload,
          id: record.entityId,
          blob: await imageResponse.blob()
        };
      }

      const transaction = db.transaction([store, 'syncQueue'], 'readwrite');
      if (!await transaction.objectStore('syncQueue').get(`${record.kind}:${record.entityId}`)) {
        if (record.deleted) {
          await transaction.objectStore(store).delete(record.entityId);
        } else if (image) {
          await transaction.objectStore('images').put(image);
        } else {
          await transaction.objectStore(store).put(
            record.payload as unknown as Gym | Exercise | ExerciseCatalog | TrainingGroup | Workout
          );
        }
      }
      await transaction.done;
    }
    return records.some(record => record.kind === 'catalog' && record.entityId === defaultCatalogId && !record.deleted);
  }

  private imageMetadata(image: StoredImage): Omit<StoredImage, 'blob'> {
    return {
      id: image.id,
      workoutId: image.workoutId,
      name: image.name,
      mimeType: image.mimeType,
      createdAt: image.createdAt
    };
  }

  private async requireOk(response: Response | Promise<Response>, action: string): Promise<void> {
    const result = await response;
    if (!result.ok) {
      throw new Error(`Não foi possível ${action} (${result.status}).`);
    }
  }

  private messageOf(error: unknown): string {
    return error instanceof Error ? error.message : 'A sincronização falhou.';
  }
}
