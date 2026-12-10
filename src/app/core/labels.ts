import { Exercise, MuscleGroup } from './models';

export function equipmentCategoryLabel(category: Exercise['equipmentCategory']): string {
  switch (category) {
    case 'machine': return 'Máquina';
    case 'free': return 'Peso livre';
    case 'bodyweight': return 'Peso corporal';
    default: return '';
  }
}

export function muscleLabel(muscle: MuscleGroup | string): string {
  const labels: Record<string, string> = {
    chest: 'peito',
    'upper-back': 'costas superiores',
    'lower-back': 'lombar',
    shoulders: 'ombros',
    biceps: 'bíceps',
    triceps: 'tríceps',
    forearms: 'antebraços',
    core: 'abdômen',
    quadriceps: 'quadríceps',
    hamstrings: 'posteriores',
    adductors: 'adutores',
    glutes: 'glúteos',
    calves: 'panturrilhas'
  };
  return labels[muscle] ?? muscle.replace('-', ' ');
}
