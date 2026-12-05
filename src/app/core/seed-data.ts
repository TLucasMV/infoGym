import { Exercise, Gym, TrainingGroup } from './models';
import { catalogExercises, catalogGroups } from './exercise-catalog';

export const seedGyms: Gym[] = [
  { id: 'my-gym', name: 'Minha academia', createdAt: '2025-01-01T00:00:00.000Z' }
];

export const legacyTrainingGroups: TrainingGroup[] = [
  {
    id: 'group-biceps',
    name: 'Bíceps',
    regions: ['Cabeça longa', 'Cabeça curta', 'Braquial'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-triceps',
    name: 'Tríceps',
    regions: ['Cabeça longa', 'Cabeça lateral', 'Cabeça medial'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-chest',
    name: 'Peito',
    regions: ['Peitoral superior', 'Peitoral médio', 'Peitoral inferior'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-back',
    name: 'Costas',
    regions: ['Dorsal superior', 'Dorsal médio', 'Largura', 'Lombar'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-forearms',
    name: 'Antebraço',
    regions: ['Flexores', 'Extensores', 'Braquiorradial'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-trapezius',
    name: 'Trapézio',
    regions: ['Trapézio superior', 'Trapézio médio', 'Trapézio inferior'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-shoulders',
    name: 'Ombros',
    regions: ['Deltóide anterior', 'Deltóide lateral', 'Deltóide posterior'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-legs',
    name: 'Pernas',
    regions: ['Quadríceps', 'Posteriores', 'Panturrilhas', 'Adutores'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-abs',
    name: 'Abdômen',
    regions: ['Reto abdominal', 'Oblíquos', 'Core profundo'],
    createdAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'group-glutes',
    name: 'Glúteos',
    regions: ['Glúteo máximo', 'Glúteo médio', 'Glúteo mínimo'],
    createdAt: '2025-01-01T00:00:00.000Z'
  }
];

export const legacyExercises: Exercise[] = [
  {
    id: 'barbell-bench-press',
    name: 'Supino reto com barra',
    trainingGroupIds: ['group-chest', 'group-triceps'],
    targetRegions: ['Peitoral médio', 'Cabeça medial'],
    muscleGroups: ['chest', 'triceps', 'shoulders'],
    movement: 'push',
    equipment: 'Barra'
  },
  {
    id: 'incline-dumbbell-press',
    name: 'Supino inclinado com halteres',
    trainingGroupIds: ['group-chest', 'group-triceps'],
    targetRegions: ['Peitoral superior', 'Cabeça medial'],
    muscleGroups: ['chest', 'shoulders', 'triceps'],
    movement: 'push',
    equipment: 'Halteres'
  },
  {
    id: 'cable-chest-fly',
    name: 'Crucifixo no cabo',
    trainingGroupIds: ['group-chest'],
    targetRegions: ['Peitoral médio'],
    muscleGroups: ['chest'],
    movement: 'push',
    equipment: 'Cabo'
  },
  {
    id: 'decline-bench-press',
    name: 'Supino declinado',
    trainingGroupIds: ['group-chest'],
    targetRegions: ['Peitoral inferior'],
    muscleGroups: ['chest', 'triceps'],
    movement: 'push',
    equipment: 'Barra'
  },
  {
    id: 'lat-pulldown',
    name: 'Puxada na frente',
    trainingGroupIds: ['group-back', 'group-biceps'],
    targetRegions: ['Largura', 'Cabeça longa'],
    muscleGroups: ['upper-back', 'biceps'],
    movement: 'pull',
    equipment: 'Cabo'
  },
  {
    id: 'barbell-row',
    name: 'Remada curvada com barra',
    trainingGroupIds: ['group-back', 'group-biceps'],
    targetRegions: ['Dorsal superior', 'Dorsal médio', 'Cabeça longa'],
    muscleGroups: ['upper-back', 'lower-back', 'biceps'],
    movement: 'pull',
    equipment: 'Barra'
  },
  {
    id: 'seated-cable-row',
    name: 'Remada sentada no cabo',
    trainingGroupIds: ['group-back', 'group-biceps'],
    targetRegions: ['Dorsal médio', 'Cabeça longa'],
    muscleGroups: ['upper-back', 'biceps'],
    movement: 'pull',
    equipment: 'Cabo'
  },
  {
    id: 'back-extension',
    name: 'Extensão lombar',
    trainingGroupIds: ['group-back'],
    targetRegions: ['Lombar'],
    muscleGroups: ['lower-back', 'glutes'],
    movement: 'pull',
    equipment: 'Máquina'
  },
  {
    id: 'shoulder-press',
    name: 'Desenvolvimento de ombros',
    trainingGroupIds: ['group-shoulders', 'group-triceps'],
    targetRegions: ['Deltóide anterior', 'Cabeça lateral'],
    muscleGroups: ['shoulders', 'triceps'],
    movement: 'push',
    equipment: 'Halteres'
  },
  {
    id: 'lateral-raise',
    name: 'Elevação lateral',
    trainingGroupIds: ['group-shoulders'],
    targetRegions: ['Deltóide lateral'],
    muscleGroups: ['shoulders'],
    movement: 'push',
    equipment: 'Halteres'
  },
  {
    id: 'rear-delt-fly',
    name: 'Crucifixo inverso',
    trainingGroupIds: ['group-shoulders', 'group-back', 'group-trapezius'],
    targetRegions: ['Deltóide posterior', 'Trapézio médio'],
    muscleGroups: ['shoulders', 'upper-back'],
    movement: 'pull',
    equipment: 'Halteres'
  },
  {
    id: 'barbell-curl',
    name: 'Rosca direta com barra',
    trainingGroupIds: ['group-biceps', 'group-forearms'],
    targetRegions: ['Cabeça longa', 'Cabeça curta', 'Flexores'],
    muscleGroups: ['biceps', 'forearms'],
    movement: 'pull',
    equipment: 'Barra'
  },
  {
    id: 'hammer-curl',
    name: 'Rosca martelo',
    trainingGroupIds: ['group-biceps', 'group-forearms'],
    targetRegions: ['Braquial', 'Braquiorradial', 'Cabeça longa'],
    muscleGroups: ['biceps', 'forearms'],
    movement: 'pull',
    equipment: 'Halteres'
  },
  {
    id: 'reverse-wrist-curl',
    name: 'Rosca inversa de punho',
    trainingGroupIds: ['group-forearms'],
    targetRegions: ['Extensores'],
    muscleGroups: ['forearms'],
    movement: 'pull',
    equipment: 'Halteres'
  },
  {
    id: 'triceps-pushdown',
    name: 'Tríceps na polia',
    trainingGroupIds: ['group-triceps'],
    targetRegions: ['Cabeça lateral', 'Cabeça medial'],
    muscleGroups: ['triceps'],
    movement: 'push',
    equipment: 'Cabo'
  },
  {
    id: 'back-squat',
    name: 'Agachamento nas costas',
    trainingGroupIds: ['group-legs', 'group-glutes'],
    targetRegions: ['Quadríceps', 'Glúteo máximo', 'Panturrilhas'],
    muscleGroups: ['quadriceps', 'glutes', 'lower-back', 'core'],
    movement: 'legs',
    equipment: 'Barra'
  },
  {
    id: 'romanian-deadlift',
    name: 'Levantamento romeno',
    trainingGroupIds: ['group-legs', 'group-glutes'],
    targetRegions: ['Posteriores', 'Glúteo máximo'],
    muscleGroups: ['hamstrings', 'glutes', 'lower-back'],
    movement: 'legs',
    equipment: 'Barra'
  },
  {
    id: 'leg-press',
    name: 'Leg press',
    trainingGroupIds: ['group-legs', 'group-glutes'],
    targetRegions: ['Quadríceps', 'Glúteo máximo', 'Adutores'],
    muscleGroups: ['quadriceps', 'glutes'],
    movement: 'legs',
    equipment: 'Máquina'
  },
  {
    id: 'leg-curl',
    name: 'Mesa flexora',
    trainingGroupIds: ['group-legs'],
    targetRegions: ['Posteriores'],
    muscleGroups: ['hamstrings'],
    movement: 'legs',
    equipment: 'Máquina'
  },
  {
    id: 'calf-raise',
    name: 'Elevação de panturrilha',
    trainingGroupIds: ['group-legs'],
    targetRegions: ['Panturrilhas'],
    muscleGroups: ['calves'],
    movement: 'legs',
    equipment: 'Máquina'
  },
  {
    id: 'plank',
    name: 'Prancha',
    trainingGroupIds: ['group-abs'],
    targetRegions: ['Core profundo', 'Reto abdominal'],
    muscleGroups: ['core'],
    movement: 'core',
    equipment: 'Peso corporal'
  },
  {
    id: 'cable-crunch',
    name: 'Abdominal no cabo',
    trainingGroupIds: ['group-abs'],
    targetRegions: ['Reto abdominal', 'Oblíquos'],
    muscleGroups: ['core'],
    movement: 'core',
    equipment: 'Cabo'
  }
];

legacyExercises.push(
  {
    id: 'preacher-curl',
    name: 'Rosca Scott',
    trainingGroupIds: ['group-biceps'],
    targetRegions: ['Cabeça curta', 'Braquial'],
    muscleGroups: ['biceps', 'forearms'],
    movement: 'pull',
    equipment: 'Máquina'
  },
  {
    id: 'incline-curl',
    name: 'Rosca inclinada',
    trainingGroupIds: ['group-biceps'],
    targetRegions: ['Cabeça longa'],
    muscleGroups: ['biceps'],
    movement: 'pull',
    equipment: 'Halteres'
  },
  {
    id: 'shrug',
    name: 'Encolhimento de ombros',
    trainingGroupIds: ['group-trapezius'],
    targetRegions: ['Trapézio superior'],
    muscleGroups: ['upper-back'],
    movement: 'pull',
    equipment: 'Halteres'
  },
  {
    id: 'face-pull',
    name: 'Puxada no rosto',
    trainingGroupIds: ['group-trapezius', 'group-shoulders'],
    targetRegions: ['Trapézio inferior', 'Deltóide posterior'],
    muscleGroups: ['shoulders', 'upper-back'],
    movement: 'pull',
    equipment: 'Cabo'
  },
  {
    id: 'overhead-triceps-extension',
    name: 'Tríceps testa acima da cabeça',
    trainingGroupIds: ['group-triceps'],
    targetRegions: ['Cabeça longa'],
    muscleGroups: ['triceps'],
    movement: 'push',
    equipment: 'Cabo'
  },
  {
    id: 'hip-thrust',
    name: 'Elevação pélvica',
    trainingGroupIds: ['group-glutes'],
    targetRegions: ['Glúteo máximo'],
    muscleGroups: ['glutes', 'hamstrings'],
    movement: 'legs',
    equipment: 'Barra'
  },
  {
    id: 'hip-abduction',
    name: 'Abdução de quadril',
    trainingGroupIds: ['group-glutes'],
    targetRegions: ['Glúteo médio', 'Glúteo mínimo'],
    muscleGroups: ['glutes'],
    movement: 'legs',
    equipment: 'Máquina'
  }
);

export const seedTrainingGroups = [...legacyTrainingGroups, ...catalogGroups];
export const seedExercises = [...legacyExercises, ...catalogExercises];
