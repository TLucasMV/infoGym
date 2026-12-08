import { Workout } from './models';
import { weeklyStreak } from './weekly-streak';

function completed(endedAt: string): Workout {
  return {
    id: endedAt, gymId: 'gym', kind: 'cardio', startedAt: endedAt, endedAt,
    status: 'completed', exercises: [], note: '', imageIds: [], updatedAt: endedAt
  };
}

describe('weeklyStreak', () => {
  it('counts completed consecutive weeks without breaking an unfinished current week', () => {
    const now = new Date('2025-01-15T12:00:00Z');
    const workouts = [
      completed('2025-01-02T12:00:00Z'),
      completed('2025-01-08T12:00:00Z')
    ];
    expect(weeklyStreak(workouts, now)).toEqual({ weeks: 2, completedThisWeek: false });
    workouts.push(completed('2025-01-14T12:00:00Z'));
    expect(weeklyStreak(workouts, now)).toEqual({ weeks: 3, completedThisWeek: true });
    expect(weeklyStreak(workouts, new Date('2025-01-27T12:00:00Z')))
      .toEqual({ weeks: 0, completedThisWeek: false });
  });

  it('uses the Brasília Monday boundary and ignores active and future workouts', () => {
    const now = new Date('2025-01-13T04:00:00Z');
    const sunday = completed('2025-01-13T02:59:00Z');
    const monday = completed('2025-01-13T03:00:00Z');
    expect(weeklyStreak([sunday], now)).toEqual({ weeks: 1, completedThisWeek: false });
    expect(weeklyStreak([sunday, monday], now)).toEqual({ weeks: 2, completedThisWeek: true });
    expect(weeklyStreak([{ ...monday, status: 'active' }, completed('2025-01-14T12:00:00Z')], now))
      .toEqual({ weeks: 0, completedThisWeek: false });
  });
});
