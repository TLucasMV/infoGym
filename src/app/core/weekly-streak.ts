import { Workout } from './models';

const brasiliaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const weekMs = 7 * 24 * 60 * 60 * 1000;

export function brasiliaWeekStart(date: Date): number {
  const parts = brasiliaDate.formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(part => part.type === type)?.value);
  const day = new Date(Date.UTC(value('year'), value('month') - 1, value('day')));
  const offset = (day.getUTCDay() + 6) % 7;
  return day.getTime() - offset * 24 * 60 * 60 * 1000;
}

export function weeklyStreak(workouts: Workout[], now = new Date()): {
  weeks: number;
  completedThisWeek: boolean;
} {
  const currentWeek = brasiliaWeekStart(now);
  const completedWeeks = new Set(workouts
    .filter(workout => workout.status === 'completed' && workout.endedAt)
    .map(workout => new Date(workout.endedAt!))
    .filter(date => Number.isFinite(date.getTime()) && date <= now)
    .map(brasiliaWeekStart));

  const completedThisWeek = completedWeeks.has(currentWeek);
  let week = completedThisWeek ? currentWeek : currentWeek - weekMs;
  let weeks = 0;
  while (completedWeeks.has(week)) {
    weeks++;
    week -= weekMs;
  }
  return { weeks, completedThisWeek };
}
