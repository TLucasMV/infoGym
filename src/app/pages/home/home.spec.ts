import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Workout, WorkoutExercise } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { Home } from './home';

describe('Home', () => {
  it('shows the workout action, next focus and shortcuts with the weekly estimate', () => {
    TestBed.configureTestingModule({ imports: [Home], providers: [provideRouter([])] });
    const store = TestBed.inject(WorkoutStore);
    const weeklyWeight = spyOn(store, 'weeklyEstimatedLiftedWeight').and.returnValue(1335.5);
    spyOn(store, 'weeklyFocus').and.returnValue([
      { group: { id: 'chest', name: 'Peito', regions: ['Superior'], createdAt: '' }, regions: ['Superior'] }
    ]);
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Tá pronto, franguinho?');
    expect(page.textContent).toContain('PRÓXIMO FOCO');
    expect(page.querySelector('.recommendation')?.textContent).toContain('Peito');
    expect(page.querySelector('.recommendation')?.textContent).toContain('Superior');
    expect(page.querySelector('a[href="/workout"]')?.textContent).toContain('Começar treino');
    expect(page.textContent).not.toContain('Treinos recentes');
    expect(page.textContent).not.toContain('SEQUÊNCIA SEMANAL');
    expect(page.textContent).not.toContain('FECHAMENTO SEMANAL');
    expect(page.querySelector('a[href="/history"]')?.textContent).toContain('1.335,5 kg');
    expect(page.querySelector('a[href="/history"]')?.textContent).toContain('Parabéns, franguinho!');
    expect(page.querySelector('a[href="/history"]')?.textContent).not.toContain('10 repetições por série');
    expect(page.querySelector('a[href="/library"]')?.textContent).toContain('Gerenciar treinos');
    expect(page.querySelector('a[href="/settings"]')?.textContent).toContain('Conta e configurações');
    expect(page.querySelector('a[href="/settings"]')?.textContent).toContain('Ajusta aí, frango!');
    weeklyWeight.and.returnValue(0);
    fixture.detectChanges();
    expect(page.querySelector('a[href="/history"]')?.textContent).toContain('Bora começar, franguinho!');
  });

  it('hides focus when no session was recorded in the Brazilian week', () => {
    TestBed.configureTestingModule({ imports: [Home], providers: [provideRouter([])] });
    const store = TestBed.inject(WorkoutStore);
    spyOn(store, 'weeklyFocus').and.returnValue(null);
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.recommendation')).toBeNull();
  });

  it('estimates this local week using completed strength workouts and ten reps per completed set', () => {
    TestBed.configureTestingModule({ imports: [Home], providers: [provideRouter([])] });
    const store = TestBed.inject(WorkoutStore);
    const now = new Date(2026, 11, 9, 12);
    const weekStart = store.currentWeekStart(now);
    const workout = (id: string, date: Date, exercises: WorkoutExercise[], overrides: Partial<Workout> = {}): Workout => ({
      id, gymId: '', kind: 'strength', startedAt: date.toISOString(), status: 'completed',
      exercises, note: '', imageIds: [], updatedAt: date.toISOString(), ...overrides
    });
    const entry = (overrides: Partial<WorkoutExercise>): WorkoutExercise => ({
      id: 'entry', exerciseId: 'exercise', sets: [], note: '', ...overrides
    });
    const exercises = [
      entry({ seriesCount: 3, maxWeight: 40.5 }),
      entry({ seriesCount: 3, maxWeight: null }),
      entry({ seriesCount: 3, maxWeight: 0 }),
      entry({ sets: [
        { id: 'one', weight: 12, reps: 6, completed: true },
        { id: 'two', weight: 99, reps: 10, completed: false }
      ] })
    ];
    store.workouts.set([
      workout('current', weekStart, exercises),
      workout('previous', new Date(weekStart.getTime() - 1), exercises),
      workout('future', new Date(now.getTime() + 1), exercises),
      workout('active', now, exercises, { status: 'active' }),
      workout('cardio', now, exercises, { kind: 'cardio' })
    ]);
    expect(store.weeklyEstimatedLiftedWeight(now)).toBe(1335);
    store.workouts.set([]);
    expect(store.weeklyEstimatedLiftedWeight(now)).toBe(0);
  });
});
