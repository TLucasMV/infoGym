import { Exercise, MuscleGroup, TrainingGroup } from './models';

type Row = [
  name: string, group: string, region: string, equipment: string,
  category: NonNullable<Exercise['equipmentCategory']>, muscles: MuscleGroup[],
  movement: Exercise['movement'], search: string
];

// Keep existing rows in order: their positions are persistent exercise IDs.
const rows: Row[] = [
  ['Supino inclinado com barra', 'Peito', 'Peito superior', 'Barra', 'free', ['chest'], 'push', 'barbell incline bench press'],
  ['Supino inclinado com halteres', 'Peito', 'Peito superior', 'Halteres', 'free', ['chest'], 'push', 'dumbbell incline bench press'],
  ['Chest press declinado', 'Peito', 'Peito inferior', 'Máquina', 'machine', ['chest'], 'push', 'machine decline chest press'],
  ['Crossover de cima para baixo', 'Peito', 'Peito inferior', 'Polia', 'machine', ['chest'], 'push', 'cable decline chest fly'],
  ['Supino reto com barra', 'Peito', 'Peito médio', 'Barra', 'free', ['chest'], 'push', 'barbell bench press'],
  ['Supino reto com halteres', 'Peito', 'Peito médio', 'Halteres', 'free', ['chest'], 'push', 'dumbbell bench press'],
  ['Crucifixo com halteres', 'Peito', 'Peito médio', 'Halteres', 'free', ['chest'], 'push', 'dumbbell fly'],
  ['Puxada alta na polia (barra reta ou aberta)', 'Costas', 'Dorsal', 'Polia', 'machine', ['upper-back'], 'pull', 'cable lat pulldown'],
  ['Pulldown com corda na polia', 'Costas', 'Dorsal', 'Polia', 'machine', ['upper-back'], 'pull', 'cable pulldown rope'],
  ['Remada curvada com barra', 'Costas', 'Romboides', 'Barra', 'free', ['upper-back'], 'pull', 'barbell bent over row'],
  ['Remada sentada no aparelho com apoio de peito', 'Costas', 'Romboides', 'Máquina', 'machine', ['upper-back'], 'pull', 'machine chest supported row'],
  ['Encolhimento com halteres', 'Costas', 'Trapézio', 'Halteres', 'free', ['upper-back'], 'pull', 'dumbbell shrug'],
  ['Encolhimento com barra', 'Costas', 'Trapézio', 'Barra', 'free', ['upper-back'], 'pull', 'barbell shrug'],
  ['Desenvolvimento com halteres sentado', 'Ombros', 'Deltoide anterior', 'Halteres', 'free', ['shoulders'], 'push', 'dumbbell seated shoulder press'],
  ['Elevação frontal', 'Ombros', 'Deltoide anterior', 'Halteres', 'free', ['shoulders'], 'push', 'dumbbell front raise'],
  ['Elevação lateral com halteres', 'Ombros', 'Deltoide lateral', 'Halteres', 'free', ['shoulders'], 'push', 'dumbbell lateral raise'],
  ['Máquina de elevação lateral', 'Ombros', 'Deltoide lateral', 'Máquina', 'machine', ['shoulders'], 'push', 'machine lateral raise'],
  ['Crucifixo inverso na máquina', 'Ombros', 'Deltoide posterior', 'Máquina', 'machine', ['shoulders'], 'pull', 'machine reverse fly'],
  ['Crucifixo inverso na polia (unilateral ou bilateral)', 'Ombros', 'Deltoide posterior', 'Polia', 'machine', ['shoulders'], 'pull', 'cable reverse fly'],
  ['Rosca direta com barra', 'Braços', 'Bíceps (cabeça longa e curta)', 'Barra', 'free', ['biceps'], 'pull', 'barbell curl'],
  ['Rosca Scott na máquina', 'Braços', 'Bíceps (cabeça longa e curta)', 'Máquina', 'machine', ['biceps'], 'pull', 'machine preacher curl'],
  ['Rosca martelo com halteres', 'Braços', 'Bíceps (braquial e braquiorradial)', 'Halteres', 'free', ['biceps'], 'pull', 'dumbbell hammer curl'],
  ['Rosca na polia baixa com corda', 'Braços', 'Bíceps (braquial e braquiorradial)', 'Polia', 'machine', ['biceps'], 'pull', 'cable rope hammer curl'],
  ['Tríceps francês ou testa acima da cabeça com halter', 'Braços', 'Tríceps (cabeça longa)', 'Halteres', 'free', ['triceps'], 'push', 'dumbbell overhead triceps extension'],
  ['Tríceps francês ou testa acima da cabeça com barra W', 'Braços', 'Tríceps (cabeça longa)', 'Barra W', 'free', ['triceps'], 'push', 'ez bar overhead triceps extension'],
  ['Tríceps francês ou testa acima da cabeça na polia', 'Braços', 'Tríceps (cabeça longa)', 'Polia', 'machine', ['triceps'], 'push', 'cable overhead triceps extension'],
  ['Tríceps pulley com barra reta', 'Braços', 'Tríceps (cabeças lateral e medial)', 'Polia', 'machine', ['triceps'], 'push', 'cable pushdown straight bar'],
  ['Tríceps pulley com corda', 'Braços', 'Tríceps (cabeças lateral e medial)', 'Polia', 'machine', ['triceps'], 'push', 'cable rope pushdown'],
  ['Tríceps press sentado', 'Braços', 'Tríceps (cabeças lateral e medial)', 'Máquina', 'machine', ['triceps'], 'push', 'machine seated triceps press'],
  ['Rosca de punho com barra', 'Braços', 'Antebraço', 'Barra', 'free', ['forearms'], 'pull', 'barbell wrist curl'],
  ['Rosca de punho com halteres', 'Braços', 'Antebraço', 'Halteres', 'free', ['forearms'], 'pull', 'dumbbell wrist curl'],
  ['Rosca inversa com barra reta', 'Braços', 'Antebraço', 'Barra', 'free', ['forearms'], 'pull', 'barbell reverse curl'],
  ['Rosca inversa com barra W', 'Braços', 'Antebraço', 'Barra W', 'free', ['forearms'], 'pull', 'ez bar reverse curl'],
  ['Rosca inversa na polia', 'Braços', 'Antebraço', 'Polia', 'machine', ['forearms'], 'pull', 'cable reverse curl'],
  ['Agachamento livre com barra', 'Pernas', 'Quadríceps', 'Barra', 'free', ['quadriceps'], 'legs', 'barbell full squat'],
  ['Agachamento no Smith', 'Pernas', 'Quadríceps', 'Smith', 'machine', ['quadriceps'], 'legs', 'smith squat'],
  ['Cadeira extensora', 'Pernas', 'Quadríceps', 'Máquina', 'machine', ['quadriceps'], 'legs', 'machine leg extension'],
  ['Agachamento Hack', 'Pernas', 'Quadríceps', 'Máquina', 'machine', ['quadriceps'], 'legs', 'sled hack squat'],
  ['Stiff com barra', 'Pernas', 'Posteriores da coxa', 'Barra', 'free', ['hamstrings'], 'legs', 'barbell stiff leg deadlift'],
  ['Stiff com halteres', 'Pernas', 'Posteriores da coxa', 'Halteres', 'free', ['hamstrings'], 'legs', 'dumbbell stiff leg deadlift'],
  ['Mesa flexora deitada', 'Pernas', 'Posteriores da coxa', 'Máquina', 'machine', ['hamstrings'], 'legs', 'machine lying leg curl'],
  ['Cadeira flexora', 'Pernas', 'Posteriores da coxa', 'Máquina', 'machine', ['hamstrings'], 'legs', 'machine seated leg curl'],
  ['Panturrilha em pé no degrau com peso corporal', 'Pernas', 'Panturrilhas', 'Peso corporal', 'free', ['calves'], 'legs', 'bodyweight standing calf raise'],
  ['Panturrilha em pé no degrau com halter', 'Pernas', 'Panturrilhas', 'Halteres', 'free', ['calves'], 'legs', 'dumbbell standing calf raise'],
  ['Panturrilha sentado na máquina', 'Pernas', 'Panturrilhas', 'Máquina', 'machine', ['calves'], 'legs', 'machine seated calf raise'],
  ['Elevação pélvica com barra', 'Pernas', 'Glúteos', 'Barra', 'free', ['glutes'], 'legs', 'barbell glute bridge'],
  ['Elevação pélvica na máquina', 'Pernas', 'Glúteos', 'Máquina', 'machine', ['glutes'], 'legs', 'machine hip thrust'],
  ['Cadeira abdutora', 'Pernas', 'Glúteos', 'Máquina', 'machine', ['glutes'], 'legs', 'machine hip abduction'],
  ['Cadeira adutora', 'Pernas', 'Adutores', 'Máquina', 'machine', ['adductors'], 'legs', 'machine hip adduction']
];

const createdAt = '2025-01-01T00:00:00.000Z';
const groupNames = [...new Set(rows.map(row => row[1]))];
const previousGroupId = (name: string) => `frango-essencial-group-${groupNames.indexOf(name) + 1}`;

export const previousEssencialExercises: Exercise[] = rows.map(([name, group, region, equipment, equipmentCategory, muscleGroups, movement], index) => ({
  id: `frango-essencial-exercise-${index + 1}`,
  name, trainingGroupIds: [previousGroupId(group)], targetRegions: [region],
  equipment, equipmentCategory, muscleGroups, movement, custom: true
}));

// Existing group IDs 1–5 must remain reserved for historical workouts.
const groups = [
  ['1', 'Peito'], ['2', 'Costas'], ['3', 'Ombros'], ['6', 'Bíceps'],
  ['7', 'Tríceps'], ['8', 'Antebraço'], ['9', 'Quadríceps'],
  ['10', 'Posteriores da coxa'], ['11', 'Panturrilhas'], ['12', 'Glúteos'], ['13', 'Adutores']
] as const;

const updatedGroupId = (index: number): string => {
  const number = index + 1;
  const id = number <= 7 ? '1' : number <= 13 ? '2' : number <= 19 ? '3' :
    number <= 23 ? '6' : number <= 29 ? '7' : number <= 34 ? '8' :
    number <= 38 ? '9' : number <= 42 ? '10' : number <= 45 ? '11' :
    number <= 48 ? '12' : '13';
  return `frango-essencial-group-${id}`;
};

export const essencialExercises: Exercise[] = previousEssencialExercises.map((exercise, index) => ({
  ...exercise, trainingGroupIds: [updatedGroupId(index)]
}));

export const essencialGroups: TrainingGroup[] = groups.map(([id, name]) => ({
  id: `frango-essencial-group-${id}`, name,
  regions: [...new Set(essencialExercises.filter(exercise =>
    exercise.trainingGroupIds?.includes(`frango-essencial-group-${id}`)
  ).flatMap(exercise => exercise.targetRegions ?? []))],
  createdAt, custom: true
}));

export const essencialSearchTerms: [string, string][] = rows.map(row => [row[0], row[7]]);
