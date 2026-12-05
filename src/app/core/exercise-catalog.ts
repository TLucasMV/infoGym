import { Exercise, MuscleGroup, TrainingGroup } from './models';

type EquipmentCategory = NonNullable<Exercise['equipmentCategory']>;
type CatalogRow = [
  id: string, name: string, region: string | string[], equipment: string, category: EquipmentCategory,
  muscles?: MuscleGroup[], movement?: Exercise['movement']
];

const createdAt = '2025-01-01T00:00:00.000Z';

function group(id: string, name: string, regions: string[]): TrainingGroup {
  return { id: `catalog-${id}`, name, regions, createdAt };
}

export const catalogGroups: TrainingGroup[] = [
  group('back', 'Costas', ['Dorsal (largura)', 'Meio das costas (espessura)', 'Asa/lateral alta']),
  group('chest', 'Peito', ['Peito superior', 'Peito médio', 'Peito inferior']),
  group('biceps', 'Bíceps', ['Cabeça longa', 'Cabeça curta', 'Braquial']),
  group('triceps', 'Tríceps', ['Cabeça longa', 'Cabeça lateral', 'Cabeça medial']),
  group('shoulders', 'Ombro', ['Ombro frontal', 'Ombro lateral', 'Ombro posterior']),
  group('hamstrings', 'Posterior de Coxa', ['Parte de fora', 'Parte de dentro']),
  group('quadriceps', 'Quadríceps', ['Meio da coxa', 'Parte de fora da coxa', 'Parte de dentro da coxa (gota)', 'Parte profunda da coxa']),
  group('forearms', 'Antebraço', ['Parte de cima/lateral', 'Parte de dentro', 'Parte de fora']),
  group('varied', 'Variados', ['Trapézio superior', 'Lombar', 'Abdômen frontal', 'Abdômen lateral', 'Glúteo maior', 'Panturrilha alta'])
];

function exercises(
  groupId: string,
  muscles: MuscleGroup[],
  movement: Exercise['movement'],
  rows: CatalogRow[]
): Exercise[] {
  return rows.map(([id, name, region, equipment, equipmentCategory, rowMuscles, rowMovement]) => ({
    id: `catalog-${id}`,
    name,
    trainingGroupIds: [`catalog-${groupId}`],
    targetRegions: Array.isArray(region) ? region : [region],
    muscleGroups: rowMuscles ?? muscles,
    movement: rowMovement ?? movement,
    equipment,
    equipmentCategory
  }));
}

export const catalogExercises: Exercise[] = [
  ...exercises('back', ['upper-back'], 'pull', [
    ['lat-pulldown-bar', 'Puxada alta na polia com barra reta', 'Dorsal (largura)', 'Polia', 'machine'],
    ['lat-pulldown-triangle', 'Puxada alta na polia com triângulo', 'Dorsal (largura)', 'Polia', 'machine'],
    ['legacy-lat-pulldown', 'Puxada na frente', 'Dorsal (largura)', 'Polia', 'machine'],
    ['machine-row', 'Remada baixa na máquina', 'Meio das costas (espessura)', 'Máquina', 'machine'],
    ['barbell-row', 'Remada curvada com barra', 'Meio das costas (espessura)', 'Barra', 'free'],
    ['seated-cable-row', 'Remada sentada no cabo', 'Meio das costas (espessura)', 'Polia', 'machine'],
    ['pulldown-rope', 'Pulldown na polia alta com corda', 'Asa/lateral alta', 'Polia', 'machine'],
    ['pulldown-bar', 'Pulldown na polia alta com barra reta', 'Asa/lateral alta', 'Polia', 'machine']
  ]),
  ...exercises('chest', ['chest'], 'push', [
    ['incline-dumbbell-press', 'Supino inclinado com halteres (30° a 45°)', 'Peito superior', 'Halteres', 'free'],
    ['machine-chest-press', 'Supino reto na máquina articulada', 'Peito médio', 'Máquina', 'machine'],
    ['dumbbell-bench-press', 'Supino reto com halteres', 'Peito médio', 'Halteres', 'free'],
    ['barbell-bench-press', 'Supino reto com barra', 'Peito médio', 'Barra', 'free'],
    ['cable-chest-fly', 'Crucifixo no cabo', 'Peito médio', 'Polia', 'machine'],
    ['chest-dips', 'Paralelas (mergulho)', 'Peito inferior', 'Paralelas', 'bodyweight'],
    ['decline-dumbbell-press', 'Supino declinado com halteres', 'Peito inferior', 'Halteres', 'free'],
    ['decline-barbell-press', 'Supino declinado com barra', 'Peito inferior', 'Barra', 'free']
  ]),
  ...exercises('biceps', ['biceps'], 'pull', [
    ['incline-dumbbell-curl', 'Rosca inclinada com halteres (45°)', 'Cabeça longa', 'Halteres', 'free'],
    ['barbell-curl', 'Rosca direta com barra', ['Cabeça longa', 'Cabeça curta'], 'Barra', 'free'],
    ['machine-preacher-curl', 'Rosca Scott na máquina', 'Cabeça curta', 'Máquina', 'machine'],
    ['dumbbell-preacher-curl', 'Rosca Scott com halteres', 'Cabeça curta', 'Halteres', 'free'],
    ['dumbbell-hammer-curl', 'Rosca martelo com halteres', 'Braquial', 'Halteres', 'free'],
    ['cable-hammer-curl', 'Rosca martelo na polia com corda', 'Braquial', 'Polia', 'machine']
  ]),
  ...exercises('triceps', ['triceps'], 'push', [
    ['dumbbell-french-press', 'Tríceps francês com halter', 'Cabeça longa', 'Halter', 'free'],
    ['cable-overhead-extension', 'Tríceps francês na polia acima da cabeça', 'Cabeça longa', 'Polia', 'machine'],
    ['triceps-pushdown-bar', 'Tríceps pulley com barra reta', 'Cabeça lateral', 'Polia', 'machine'],
    ['triceps-pushdown-rope', 'Tríceps pulley com corda', 'Cabeça lateral', 'Polia', 'machine'],
    ['legacy-triceps-pushdown', 'Tríceps na polia', 'Cabeça lateral', 'Polia', 'machine'],
    ['dumbbell-skullcrusher', 'Tríceps testa com halteres', 'Cabeça medial', 'Halteres', 'free'],
    ['reverse-grip-pushdown', 'Tríceps na polia com pegada invertida', 'Cabeça medial', 'Polia', 'machine']
  ]),
  ...exercises('shoulders', ['shoulders'], 'push', [
    ['dumbbell-shoulder-press', 'Desenvolvimento com halteres', 'Ombro frontal', 'Halteres', 'free'],
    ['machine-shoulder-press', 'Desenvolvimento na máquina', 'Ombro frontal', 'Máquina', 'machine'],
    ['dumbbell-lateral-raise', 'Elevação lateral com halteres', 'Ombro lateral', 'Halteres', 'free'],
    ['cable-lateral-raise', 'Elevação lateral na polia', 'Ombro lateral', 'Polia', 'machine'],
    ['machine-reverse-fly', 'Crucifixo inverso na máquina', 'Ombro posterior', 'Máquina', 'machine'],
    ['dumbbell-reverse-fly', 'Crucifixo inverso com halteres', 'Ombro posterior', 'Halteres', 'free'],
    ['face-pull', 'Puxada no rosto', 'Ombro posterior', 'Polia', 'machine']
  ]),
  ...exercises('hamstrings', ['hamstrings'], 'legs', [
    ['seated-leg-curl', 'Cadeira flexora', 'Parte de fora', 'Máquina', 'machine'],
    ['lying-leg-curl', 'Mesa flexora', 'Parte de fora', 'Máquina', 'machine'],
    ['dumbbell-stiff', 'Stiff com halteres', 'Parte de dentro', 'Halteres', 'free'],
    ['barbell-stiff', 'Stiff com barra', 'Parte de dentro', 'Barra', 'free'],
    ['romanian-deadlift', 'Levantamento romeno', 'Parte de dentro', 'Barra', 'free']
  ]),
  ...exercises('quadriceps', ['quadriceps'], 'legs', [
    ['leg-extension', 'Cadeira extensora', 'Meio da coxa', 'Máquina', 'machine'],
    ['hack-squat', 'Agachamento Hack', ['Parte de fora da coxa', 'Parte profunda da coxa'], 'Máquina', 'machine'],
    ['leg-press-narrow', 'Leg Press 45° com pés próximos', 'Parte de fora da coxa', 'Leg Press', 'machine'],
    ['leg-press-inner', 'Leg Press 45°', 'Parte de dentro da coxa (gota)', 'Leg Press', 'machine'],
    ['legacy-leg-press', 'Leg press', [], 'Máquina', 'machine'],
    ['squat-toes-out', 'Agachamento com pés levemente para fora', ['Parte de dentro da coxa (gota)', 'Parte profunda da coxa'], 'Barra', 'free'],
    ['free-squat', 'Agachamento livre', 'Parte profunda da coxa', 'Barra', 'free'],
    ['smith-squat', 'Agachamento no Smith', 'Parte profunda da coxa', 'Smith', 'machine']
  ]),
  ...exercises('forearms', ['forearms'], 'pull', [
    ['cable-reverse-curl', 'Rosca invertida na polia', 'Parte de cima/lateral', 'Polia', 'machine'],
    ['dumbbell-reverse-curl', 'Rosca invertida com halteres', 'Parte de cima/lateral', 'Halteres', 'free'],
    ['dumbbell-wrist-curl', 'Rosca de punho com halteres', 'Parte de dentro', 'Halteres', 'free'],
    ['dumbbell-reverse-wrist-curl', 'Rosca de punho invertida com halteres', 'Parte de fora', 'Halteres', 'free']
  ]),
  ...exercises('varied', ['upper-back'], 'pull', [
    ['dumbbell-shrug', 'Encolhimento com halteres', 'Trapézio superior', 'Halteres', 'free'],
    ['smith-shrug', 'Encolhimento no Smith', 'Trapézio superior', 'Smith', 'machine'],
    ['roman-bench-extension', 'Hiperextensão lombar no banco romano', 'Lombar', 'Banco romano', 'bodyweight', ['lower-back']],
    ['machine-back-extension', 'Extensão lombar', 'Lombar', 'Máquina', 'machine', ['lower-back']],
    ['deadlift', 'Levantamento terra', 'Lombar', 'Barra', 'free', ['lower-back']],
    ['rope-crunch', 'Abdominal supra na polia alta com corda', 'Abdômen frontal', 'Polia', 'machine', ['core'], 'core'],
    ['cable-crunch', 'Abdominal no cabo', 'Abdômen frontal', 'Polia', 'machine', ['core'], 'core'],
    ['plank', 'Prancha', [], 'Peso corporal', 'bodyweight', ['core'], 'core'],
    ['roman-bench-oblique', 'Abdominal oblíquo no banco romano', 'Abdômen lateral', 'Banco romano', 'bodyweight', ['core'], 'core'],
    ['dumbbell-side-bend', 'Flexão lateral com halter', 'Abdômen lateral', 'Halter', 'free', ['core'], 'core'],
    ['machine-hip-thrust', 'Elevação pélvica na máquina', 'Glúteo maior', 'Máquina', 'machine', ['glutes'], 'legs'],
    ['barbell-hip-thrust', 'Elevação pélvica com barra', 'Glúteo maior', 'Barra', 'free', ['glutes'], 'legs'],
    ['hip-abduction', 'Abdução de quadril', [], 'Máquina', 'machine', ['glutes'], 'legs'],
    ['standing-calf-raise', 'Panturrilha em pé na máquina', 'Panturrilha alta', 'Máquina', 'machine', ['calves'], 'legs'],
    ['calf-raise', 'Elevação de panturrilha', 'Panturrilha alta', 'Máquina', 'machine', ['calves'], 'legs'],
    ['leg-press-calf-raise', 'Panturrilha no Leg Press', 'Panturrilha alta', 'Leg Press', 'machine', ['calves'], 'legs']
  ])
];

const previousExerciseIds: Record<string, string> = {
  'catalog-barbell-row': 'barbell-row',
  'catalog-legacy-lat-pulldown': 'lat-pulldown',
  'catalog-seated-cable-row': 'seated-cable-row',
  'catalog-barbell-bench-press': 'barbell-bench-press',
  'catalog-cable-chest-fly': 'cable-chest-fly',
  'catalog-decline-barbell-press': 'decline-bench-press',
  'catalog-incline-dumbbell-press': 'incline-dumbbell-press',
  'catalog-incline-dumbbell-curl': 'incline-curl',
  'catalog-barbell-curl': 'barbell-curl',
  'catalog-machine-preacher-curl': 'preacher-curl',
  'catalog-dumbbell-hammer-curl': 'hammer-curl',
  'catalog-cable-overhead-extension': 'overhead-triceps-extension',
  'catalog-legacy-triceps-pushdown': 'triceps-pushdown',
  'catalog-dumbbell-shoulder-press': 'shoulder-press',
  'catalog-dumbbell-lateral-raise': 'lateral-raise',
  'catalog-dumbbell-reverse-fly': 'rear-delt-fly',
  'catalog-face-pull': 'face-pull',
  'catalog-lying-leg-curl': 'leg-curl',
  'catalog-romanian-deadlift': 'romanian-deadlift',
  'catalog-legacy-leg-press': 'leg-press',
  'catalog-free-squat': 'back-squat',
  'catalog-dumbbell-reverse-wrist-curl': 'reverse-wrist-curl',
  'catalog-dumbbell-shrug': 'shrug',
  'catalog-machine-back-extension': 'back-extension',
  'catalog-cable-crunch': 'cable-crunch',
  'catalog-plank': 'plank',
  'catalog-barbell-hip-thrust': 'hip-thrust',
  'catalog-hip-abduction': 'hip-abduction',
  'catalog-calf-raise': 'calf-raise'
};

export function previousCatalogExerciseId(id: string): string | undefined {
  return previousExerciseIds[id];
}
