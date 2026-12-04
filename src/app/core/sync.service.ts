import { inject, Injectable, signal } from '@angular/core';
import { getDatabase } from './database';
import { Exercise, Gym, StoredImage, SyncQueueItem, TrainingGroup, Workout } from './models';
import { WorkoutStore } from './workout-store.service';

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

type StoreName = 'gyms' | 'exercises' | 'trainingGroups' | 'workouts' | 'images';

const storeByKind: Record<SyncQueueItem['type'], StoreName> = {
  gym: 'gyms',
  exercise: 'exercises',
  'training-group': 'trainingGroups',
  workout: 'workouts',
  image: 'images'
};

@Injectable({ providedIn: 'root' })
export class SyncService {
  readonly online = signal(navigator.onLine);
  readonly state = signal<SyncState>('local');
  readonly userName = signal<string | null>(null);
  readonly queuedCount = signal(0);
  readonly error = signal<string | null>(null);
  configured = false;

  private readonly store = inject(WorkoutStore);
  private syncing = false;

  async initialize(): Promise<void> {
    window.addEventListener('online', () => {
      this.online.set(true);
      void this.syncNow();
    });
    window.addEventListener('offline', () => {
      this.online.set(false);
      if (this.configured) {
        this.state.set('offline');
      }
    });

    await this.refreshQueueCount();
    try {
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
        this.userName.set(null);
        this.state.set('local');
        return;
      }
      if (!current.ok) {
        throw new Error(`Não foi possível verificar a conta (${current.status}).`);
      }

      const user = await current.json() as CurrentUser;
      this.userName.set(user.name || user.email || 'Conta Google');
      this.state.set(this.online() ? 'synced' : 'offline');
      if (this.online()) {
        await this.syncNow();
      }
    } catch (error) {
      this.configured = false;
      this.state.set('error');
      this.error.set(this.messageOf(error));
    }
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.configured) {
      throw new Error('O login do Google ainda não está configurado no servidor.');
    }
    if (!this.online()) {
      throw new Error('É necessário estar conectado à internet para entrar.');
    }

    window.location.assign(`/auth/login?returnUrl=${encodeURIComponent(window.location.pathname)}`);
  }

  async signOut(): Promise<void> {
    const response = await fetch('/auth/logout', { method: 'POST' });
    if (!response.ok) {
      throw new Error(`Não foi possível sair da conta (${response.status}).`);
    }
    this.userName.set(null);
    this.state.set('local');
  }

  async refreshQueueCount(): Promise<void> {
    const db = await getDatabase();
    this.queuedCount.set(await db.count('syncQueue'));
  }

  async syncNow(): Promise<void> {
    await this.refreshQueueCount();
    if (this.syncing || !this.online() || !this.configured || !this.userName()) {
      if (!this.online() && this.configured) {
        this.state.set('offline');
      }
      return;
    }

    this.syncing = true;
    this.state.set('syncing');
    this.error.set(null);
    try {
      const db = await getDatabase();
      const queue = await db.getAll('syncQueue');
      for (const item of queue) {
        await this.uploadItem(item);
        await db.delete('syncQueue', item.id);
      }

      await this.downloadRemoteRecords();
      await this.store.refresh();
      await this.refreshQueueCount();
      this.state.set('synced');
    } catch (error) {
      this.state.set('error');
      this.error.set(this.messageOf(error));
    } finally {
      this.syncing = false;
    }
  }

  private async uploadItem(item: SyncQueueItem): Promise<void> {
    const resource = `/api/sync/${item.type}/${encodeURIComponent(item.entityId)}`;
    if (item.deleted) {
      await this.requireOk(fetch(resource, { method: 'DELETE' }), 'excluir');
      return;
    }

    const db = await getDatabase();
    if (item.type === 'image') {
      const image = await db.get('images', item.entityId);
      if (!image) {
        return;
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
      return;
    }

    const entity = await db.get(storeByKind[item.type], item.entityId);
    if (!entity) {
      return;
    }
    await this.requireOk(
      fetch(resource, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entity)
      }),
      'sincronizar'
    );
  }

  private async downloadRemoteRecords(): Promise<void> {
    const response = await fetch('/api/sync', { cache: 'no-store' });
    await this.requireOk(response, 'buscar os dados');
    const records = await response.json() as SyncRecord[];
    const db = await getDatabase();

    for (const record of records) {
      if (await db.get('syncQueue', `${record.kind}:${record.entityId}`)) {
        continue;
      }
      const store = storeByKind[record.kind];
      if (record.deleted) {
        await db.delete(store, record.entityId);
        continue;
      }
      if (record.kind === 'image') {
        const imageResponse = await fetch(`/api/images/${encodeURIComponent(record.entityId)}`);
        if (imageResponse.status === 404) {
          continue;
        }
        await this.requireOk(imageResponse, 'baixar a imagem');
        const payload = record.payload as unknown as Omit<StoredImage, 'blob'>;
        await db.put('images', {
          ...payload,
          id: record.entityId,
          blob: await imageResponse.blob()
        });
        continue;
      }

      await db.put(store, record.payload as unknown as Gym | Exercise | TrainingGroup | Workout);
    }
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
