import { Injectable, signal } from '@angular/core';
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { FirebaseStorage } from 'firebase/storage';
import { getDatabase } from './database';
import { environment } from '../../environments/environment';

export type SyncState = 'disabled' | 'offline' | 'local' | 'syncing' | 'synced' | 'error';

@Injectable({ providedIn: 'root' })
export class SyncService {
  readonly online = signal(navigator.onLine);
  readonly state = signal<SyncState>('local');
  readonly userName = signal<string | null>(null);
  readonly queuedCount = signal(0);
  readonly error = signal<string | null>(null);
  readonly configured = Boolean(environment.firebase.apiKey && environment.firebase.projectId);

  private app?: FirebaseApp;
  private auth?: Auth;
  private firestore?: Firestore;
  private storage?: FirebaseStorage;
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
    if (!this.configured) {
      this.state.set('disabled');
      return;
    }

    const [{ initializeApp }, { getAuth, onAuthStateChanged }, { getFirestore }, { getStorage }] =
      await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('firebase/firestore'),
        import('firebase/storage')
      ]);
    this.app = initializeApp(environment.firebase);
    this.auth = getAuth(this.app);
    this.firestore = getFirestore(this.app);
    this.storage = getStorage(this.app);
    onAuthStateChanged(this.auth, (user) => {
      this.userName.set(user?.displayName ?? user?.email ?? null);
      this.state.set(this.online() ? 'synced' : 'offline');
      if (user && this.online()) {
        void this.syncNow();
      }
    });
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.auth) {
      throw new Error('Adicione a configuração do Firebase antes de conectar uma conta do Google.');
    }
    if (!this.online()) {
      throw new Error('É necessário estar conectado à internet para entrar. Seus dados locais estão seguros.');
    }
    this.error.set(null);
    const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
    const provider = new GoogleAuthProvider();
    await signInWithPopup(this.auth, provider);
  }

  async signOut(): Promise<void> {
    if (this.auth) {
      const { signOut } = await import('firebase/auth');
      await signOut(this.auth);
    }
    this.state.set('local');
  }

  async refreshQueueCount(): Promise<void> {
    const db = await getDatabase();
    this.queuedCount.set(await db.count('syncQueue'));
  }

  async syncNow(): Promise<void> {
    await this.refreshQueueCount();
    if (
      this.syncing ||
      !this.online() ||
      !this.auth?.currentUser ||
      !this.firestore ||
      !this.storage
    ) {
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
      const userId = this.auth.currentUser.uid;
      const { doc, setDoc } = await import('firebase/firestore');
      const { ref, uploadBytes } = await import('firebase/storage');

      for (const item of queue) {
        if (item.type === 'image') {
          const image = await db.get('images', item.entityId);
          if (image) {
            const storageRef = ref(this.storage, `users/${userId}/images/${image.id}`);
            await uploadBytes(storageRef, image.blob, {
              contentType: image.mimeType,
              customMetadata: {
                originalName: image.name,
                workoutId: image.workoutId
              }
            });
          }
        } else if (item.type === 'gym') {
          const gym = await db.get('gyms', item.entityId);
          if (gym) {
            await setDoc(doc(this.firestore, `users/${userId}/gyms/${gym.id}`), gym);
          }
        } else if (item.type === 'exercise') {
          const exercise = await db.get('exercises', item.entityId);
          if (exercise) {
            await setDoc(doc(this.firestore, `users/${userId}/exercises/${exercise.id}`), exercise);
          }
        } else if (item.type === 'training-group') {
          const group = await db.get('trainingGroups', item.entityId);
          if (group) {
            await setDoc(doc(this.firestore, `users/${userId}/trainingGroups/${group.id}`), group);
          }
        } else {
          const workout = await db.get('workouts', item.entityId);
          if (workout) {
            await setDoc(doc(this.firestore, `users/${userId}/workouts/${workout.id}`), workout);
          }
        }
        await db.delete('syncQueue', item.id);
      }
      await this.refreshQueueCount();
      this.state.set('synced');
    } catch (error) {
      this.state.set('error');
      this.error.set(error instanceof Error ? error.message : 'A sincronização falhou.');
    } finally {
      this.syncing = false;
    }
  }
}
