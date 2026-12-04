import { DBSchema, IDBPDatabase, openDB } from 'idb';
import {
  Exercise,
  Gym,
  StoredImage,
  SyncQueueItem,
  TrainingGroup,
  Workout
} from './models';

export interface InfoGymDatabase extends DBSchema {
  gyms: {
    key: string;
    value: Gym;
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

let databasePromise: Promise<IDBPDatabase<InfoGymDatabase>> | undefined;

export function getDatabase(): Promise<IDBPDatabase<InfoGymDatabase>> {
  databasePromise ??= openDB<InfoGymDatabase>('infogym-offline', 2, {
    upgrade(db, oldVersion) {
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
    }
  });

  return databasePromise;
}
