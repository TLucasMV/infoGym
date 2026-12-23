import { inject, Injectable } from '@angular/core';
import { getDatabase } from './database';
import { CardioSession, Exercise, TrainingGroup, Workout } from './models';
import { WorkoutStore } from './workout-store.service';

type SharedExercise = Pick<Exercise, 'id' | 'name' | 'muscleGroups' | 'movement'> & {
  trainingGroupIds: string[];
  targetRegions: string[];
  equipment: string | null;
  equipmentCategory: Exercise['equipmentCategory'] | null;
};

export interface SharedWorkoutContent {
  kind: Workout['kind'];
  catalogName: string | null;
  startedAt?: string | null;
  endedAt: string;
  groups: Pick<TrainingGroup, 'id' | 'name' | 'regions'>[];
  trainingGroupIds: string[];
  exercises: { exercise: SharedExercise; seriesCount: number; maxWeight: number }[];
  cardio: CardioSession | null;
}

export interface SharedWorkout {
  id: string;
  ownerId: number;
  ownerName: string;
  content: SharedWorkoutContent;
}

@Injectable({ providedIn: 'root' })
export class WorkoutShareService {
  private readonly store = inject(WorkoutStore);

  async publish(workout: Workout): Promise<string> {
    if (workout.status !== 'completed') throw new Error('Somente treinos finalizados podem ser compartilhados.');
    const exercises: SharedWorkoutContent['exercises'] = [];
    for (const entry of workout.exercises) {
      const source = this.store.workoutExercise(entry);
      const completed = entry.sets.filter(set => set.completed && Number.isFinite(set.weight) && set.weight >= 0);
      const seriesCount = entry.seriesCount ?? completed.length;
      const maxWeight = entry.maxWeight ?? (completed.length ? Math.max(...completed.map(set => set.weight)) : null);
      if (!source || !Number.isInteger(seriesCount) || seriesCount < 1 ||
          maxWeight === null || !Number.isFinite(maxWeight) || maxWeight < 0) {
        throw new Error('Não foi possível compartilhar: há exercício sem nome, séries ou carga registrada.');
      }
      exercises.push({
        exercise: {
          id: source.id, name: source.name, trainingGroupIds: source.trainingGroupIds ?? [],
          targetRegions: source.targetRegions ?? [], muscleGroups: source.muscleGroups, movement: source.movement,
          equipment: source.equipment ?? null, equipmentCategory: source.equipmentCategory ?? null
        },
        seriesCount, maxWeight
      });
    }
    const selected = workout.kind === 'strength' ? workout.trainingGroupIds ?? [] : [];
    const groupIds = new Set([...selected, ...exercises.flatMap(item => item.exercise.trainingGroupIds)]);
    const groups = [...groupIds].map(id => {
      const group = this.store.trainingGroup(id);
      if (!group) throw new Error('Não foi possível encontrar um grupo deste treino para compartilhar.');
      return { id: group.id, name: group.name, regions: [...group.regions] };
    });
    const cardio = workout.kind === 'cardio' && workout.cardio ? {
      type: workout.cardio.type, durationMinutes: workout.cardio.durationMinutes,
      distanceKm: workout.cardio.distanceKm, calories: workout.cardio.calories,
      averageHeartRate: workout.cardio.averageHeartRate, intensity: workout.cardio.intensity
    } : null;
    const content: SharedWorkoutContent = {
      kind: workout.kind, catalogName: workout.catalogName ?? null, startedAt: workout.startedAt,
      endedAt: workout.endedAt ?? workout.startedAt,
      groups, trainingGroupIds: selected, exercises, cardio
    };
    const response = await this.request('/api/workout-shares/', 'POST', content);
    const result = await response.json() as { id?: string };
    if (!result.id) throw new Error('O servidor não retornou o link do treino.');
    return result.id;
  }

  async get(id: string): Promise<SharedWorkout> {
    const response = await this.request(`/api/workout-shares/${encodeURIComponent(id)}`, 'GET');
    return response.json() as Promise<SharedWorkout>;
  }

  async revoke(id: string): Promise<void> {
    await this.request(`/api/workout-shares/${encodeURIComponent(id)}`, 'DELETE');
  }

  async startCopy(content: SharedWorkoutContent): Promise<void> {
    const startedAt = content.startedAt ?? content.endedAt;
    if (!Number.isFinite(Date.parse(startedAt))) {
      throw new Error('O treino compartilhado contém uma data inválida.');
    }
    const sourceGroups = new Set(content.groups.map(group => group.id));
    if (sourceGroups.size !== content.groups.length ||
        content.trainingGroupIds.some(id => !sourceGroups.has(id)) ||
        content.exercises.some(item => item.exercise.trainingGroupIds.some(id => !sourceGroups.has(id)))) {
      throw new Error('O treino compartilhado contém um grupo inválido.');
    }
    const db = await getDatabase();
    const tx = db.transaction(['workouts', 'trainingGroups', 'exercises', 'syncQueue'], 'readwrite');
    const workouts = tx.objectStore('workouts');
    if ((await workouts.getAll()).some(workout => workout.status === 'active')) {
      await tx.done;
      throw new Error('Finalize ou cancele seu treino ativo antes de começar outro.');
    }
    const now = new Date().toISOString();
    const queue = tx.objectStore('syncQueue');
    const localGroups = await tx.objectStore('trainingGroups').getAll();
    const localExercises = await tx.objectStore('exercises').getAll();
    const groupIds = new Map<string, string>();
    for (const group of content.groups) {
      let local = localGroups.find(item => !item.followedShareId && item.name === group.name &&
        JSON.stringify(item.regions) === JSON.stringify(group.regions));
      if (!local) {
        local = { ...group, id: `training-group-${crypto.randomUUID()}`, custom: true, createdAt: now };
        await tx.objectStore('trainingGroups').add(local);
        await queue.put({
          id: `training-group:${local.id}`, type: 'training-group', entityId: local.id,
          createdAt: now, attempts: 0, changeId: crypto.randomUUID(), essentialGroupCreate: true
        });
        localGroups.push(local);
      }
      groupIds.set(group.id, local.id);
    }
    const exercises: Workout['exercises'] = [];
    for (const item of content.exercises) {
      const source = item.exercise;
      const mappedGroups = source.trainingGroupIds.map(id => groupIds.get(id)!);
      const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
      let local = localExercises.find(exercise => !exercise.followedShareId &&
        exercise.name === source.name && exercise.movement === source.movement &&
        same(exercise.trainingGroupIds ?? [], mappedGroups) &&
        same(exercise.targetRegions ?? [], source.targetRegions) &&
        same(exercise.muscleGroups, source.muscleGroups) &&
        (exercise.equipment ?? null) === source.equipment &&
        (exercise.equipmentCategory ?? null) === source.equipmentCategory);
      if (!local) {
        local = {
          id: `exercise-${crypto.randomUUID()}`, name: source.name, trainingGroupIds: mappedGroups,
          targetRegions: source.targetRegions, muscleGroups: source.muscleGroups, movement: source.movement,
          equipment: source.equipment ?? undefined, equipmentCategory: source.equipmentCategory ?? undefined, custom: true
        };
        await tx.objectStore('exercises').add(local);
        await queue.put({
          id: `exercise:${local.id}`, type: 'exercise', entityId: local.id, previousExercise: null,
          createdAt: now, attempts: 0, changeId: crypto.randomUUID()
        });
        localExercises.push(local);
      }
      exercises.push({
        id: `entry-${crypto.randomUUID()}`, exerciseId: local.id, exerciseSnapshot: structuredClone(local),
        seriesCount: item.seriesCount, maxWeight: item.maxWeight, sets: [], note: ''
      });
    }
    const selected = content.trainingGroupIds.map(id => groupIds.get(id)!);
    const workout: Workout = {
      id: `workout-${crypto.randomUUID()}`, gymId: '', catalogName: content.catalogName ?? 'Treino compartilhado',
      kind: content.kind, trainingGroupIds: selected, startedAt, updatedAt: now,
      status: 'active', exercises, note: '', imageIds: [],
      ...(content.cardio ? { cardio: { ...content.cardio } } : {})
    };
    await workouts.add(workout);
    await queue.put({
      id: `workout:${workout.id}`, type: 'workout', entityId: workout.id,
      createdAt: now, attempts: 0, changeId: crypto.randomUUID()
    });
    await tx.done;
    await this.store.refresh();
    this.store.revision.update(value => value + 1);
  }

  private async request(path: string, method: string, body?: SharedWorkoutContent): Promise<Response> {
    const response = await fetch(path, {
      method, cache: 'no-store',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
    if (!response.ok) {
      if (response.status === 401) throw new Error('Entre na sua conta para compartilhar ou abrir este treino.');
      if (response.status === 404) throw new Error('Este link não existe ou foi desativado.');
      if (response.status === 413) throw new Error('O treino é grande demais para compartilhar.');
      throw new Error(`Não foi possível acessar o treino compartilhado (${response.status}).`);
    }
    return response;
  }
}
