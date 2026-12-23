import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  Exercise,
  ExerciseCatalog,
  Gym,
  StoredImage,
  SyncQueueItem,
  TrainingGroup,
  Workout
} from './models';

export interface BoraFrangoDatabase extends DBSchema {
  gyms: {
    key: string;
    value: Gym;
  };
  catalogs: {
    key: string;
    value: ExerciseCatalog;
  };
  metadata: {
    key: string;
    value: { key: string; pending: boolean; catalog?: ExerciseCatalog };
  };
  exercises: {
    key: string;
    value: Exercise;
  };
  trainingGroups: {
    key: string;
    value: TrainingGroup;
  };
  workouts: {
    key: string;
    value: Workout;
    indexes: {
      'by-status': string;
      'by-gym': string;
      'by-started-at': string;
    };
  };
  images: {
    key: string;
    value: StoredImage;
    indexes: {
      'by-workout': string;
    };
  };
  syncQueue: {
    key: string;
    value: SyncQueueItem;
  };
}

let databasePromise: Promise<IDBPDatabase<BoraFrangoDatabase>> | undefined;

export function getDatabase(): Promise<IDBPDatabase<BoraFrangoDatabase>> {
  databasePromise ??= openDB<BoraFrangoDatabase>('infogym-offline', 4, {
    upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        db.createObjectStore('gyms', { keyPath: 'id' });
        db.createObjectStore('exercises', { keyPath: 'id' });

        const workouts = db.createObjectStore('workouts', { keyPath: 'id' });
        workouts.createIndex('by-status', 'status');
        workouts.createIndex('by-gym', 'gymId');
        workouts.createIndex('by-started-at', 'startedAt');

        const images = db.createObjectStore('images', { keyPath: 'id' });
        images.createIndex('by-workout', 'workoutId');

        db.createObjectStore('syncQueue', { keyPath: 'id' });
      }
      if (oldVersion < 2) {
        db.createObjectStore('trainingGroups', { keyPath: 'id' });
      }
      if (oldVersion < 3) {
        db.createObjectStore('catalogs', { keyPath: 'id' });
      }
      if (oldVersion < 4) {
        db.createObjectStore('metadata', { keyPath: 'key' });
        if (oldVersion > 0 && oldVersion < 3) {
          void transaction.objectStore('metadata').put({ key: 'legacy-catalog-migration', pending: true });
        }
      }
    }
  });

  return databasePromise;
}
