import { MuscleGroup } from './models';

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
    glutes: 'glúteos',
    calves: 'panturrilhas'
  };
  return labels[muscle] ?? muscle.replace('-', ' ');
}
