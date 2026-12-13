import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { getDatabase } from './database';
import { essencialExercises, essencialGroups } from './frango-essencial';
import { PersonalEssentialService } from './personal-essential.service';
import { SyncService } from './sync.service';
import { essencialCatalogId, WorkoutStore } from './workout-store.service';

describe('PersonalEssentialService', () => {
  it('requires sign-in and creates and reuses an independent priority-one copy', async () => {
    const userId = 987654;
    const user = { userId: signal<number | null>(null), userName: signal<string | null>(null) };
    const store = new WorkoutStore();
    TestBed.configureTestingModule({ providers: [
      { provide: WorkoutStore, useValue: store }, { provide: SyncService, useValue: user }
    ] });
    const service = TestBed.inject(PersonalEssentialService);
    await expectAsync(service.ensure()).toBeRejectedWithError(/Entre na sua conta/);
    user.userId.set(userId);
    user.userName.set('Ana Silva');
    const db = await getDatabase();
    const original = essencialExercises[0];
    const group = essencialGroups.find(item => item.id === original.trainingGroupIds?.[0])!;
    const catalog = {
      id: essencialCatalogId, name: 'Frango Essencial', gymNames: [],
      exerciseIds: [original.id], optionalExerciseIds: [original.id], order: 2, createdAt: ''
    };
    const personalId = `catalog-frango-essencial-user-${userId}`;
    const exerciseId = service.exerciseId(userId, original.id);
    const groupId = service.groupId(userId, group.id);
    const savedCatalog = await db.get('catalogs', catalog.id);
    const savedExercise = await db.get('exercises', original.id);
    const savedGroup = await db.get('trainingGroups', group.id);
    const keys = [`catalog:${personalId}`, `exercise:${exerciseId}`, `training-group:${groupId}`];
    try {
      await db.put('catalogs', catalog);
      await db.put('exercises', original);
      await db.put('trainingGroups', group);
      await store.refresh();
      const created = await service.ensure();
      expect(created.catalog.name).toBe('Frango Essencial: Ana Silva');
      expect(created.catalog.exerciseIds).toEqual([exerciseId]);
      expect(created.catalog.optionalExerciseIds).toEqual([exerciseId]);
      expect(store.catalogs()[0].id).toBe(personalId);
      expect((await db.get('exercises', exerciseId))?.trainingGroupIds).toEqual([groupId]);
      expect(await db.get('exercises', original.id)).toEqual(original);
      const copy = (await db.get('exercises', exerciseId))!;
      await store.saveExercise({ ...copy, name: 'Minha versão' }, { catalogId: personalId, optional: false });
      const reused = await service.ensure();
      expect(reused.catalog.id).toBe(personalId);
      expect((await db.get('exercises', exerciseId))?.name).toBe('Minha versão');
      expect(await db.get('catalogs', catalog.id)).toEqual(catalog);
      await expectAsync(store.saveExercise({ ...original, name: 'Não alterar' },
        { catalogId: catalog.id, optional: false })).toBeRejectedWithError(/cópia/);
    } finally {
      await db.delete('catalogs', personalId);
      await db.delete('exercises', exerciseId);
      await db.delete('trainingGroups', groupId);
      for (const key of keys) await db.delete('syncQueue', key);
      if (savedCatalog) await db.put('catalogs', savedCatalog); else await db.delete('catalogs', catalog.id);
      if (savedExercise) await db.put('exercises', savedExercise); else await db.delete('exercises', original.id);
      if (savedGroup) await db.put('trainingGroups', savedGroup); else await db.delete('trainingGroups', group.id);
    }
  });
});
