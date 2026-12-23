import { TestBed } from '@angular/core/testing';
import { Workout } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { HistoryPage } from './history';
import { WorkoutShareService } from '../../core/workout-share.service';
import { SyncService } from '../../core/sync.service';

describe('HistoryPage', () => {
  const strength: Workout = {
    id: 'strength', gymId: 'old-gym', catalogId: 'catalog-1', catalogName: 'Catálogo 1',
    kind: 'strength', startedAt: '2025-01-01T10:00:00Z', endedAt: '2025-01-01T11:00:00Z',
    status: 'completed', exercises: [], note: '', imageIds: [], updatedAt: '2025-01-01T11:00:00Z'
  };
  const legacy: Workout = { ...strength, id: 'legacy', catalogId: undefined, catalogName: undefined };
  const cardio: Workout = {
    ...strength, id: 'cardio', catalogId: 'catalog-2', catalogName: 'Catálogo 2',
    kind: 'cardio', cardio: { type: 'corrida', durationMinutes: 25 }
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HistoryPage] });
    const store = TestBed.inject(WorkoutStore);
    store.catalogs.set([
      { id: 'catalog-1', name: 'Catálogo 1', gymNames: [], exerciseIds: [], order: 0, createdAt: '' },
      { id: 'catalog-2', name: 'Catálogo 2', gymNames: [], exerciseIds: [], order: 1, createdAt: '' }
    ]);
    store.gyms.set([{ id: 'old-gym', name: 'Academia antiga', createdAt: '' }]);
    store.workouts.set([strength, legacy, cardio]);
    spyOn(store, 'imagesForWorkout').and.resolveTo([]);
  });

  it('filters by catalog while retaining legacy workouts under all workouts', () => {
    const fixture = TestBed.createComponent(HistoryPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const select = page.querySelector('select')!;
    expect(Array.from(select.options).map(option => option.textContent?.trim())).toEqual([
      'Todos os treinos', 'Catálogo 1', 'Catálogo 2'
    ]);
    expect(page.querySelectorAll('.history-card').length).toBe(3);
    expect(page.textContent).toContain('Academia antiga');

    select.value = 'catalog-1';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(page.querySelectorAll('.history-card').length).toBe(1);
    expect(page.querySelector('.history-summary')?.textContent).toContain('Catálogo 1');

    select.value = '';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(page.querySelectorAll('.history-card').length).toBe(3);
  });

  it('shows duration for cardio but not for strength workouts', async () => {
    const fixture = TestBed.createComponent(HistoryPage);
    fixture.detectChanges();
    await fixture.componentInstance.toggleWorkout(strength);
    fixture.detectChanges();
    let details = fixture.nativeElement.querySelector('.history-details') as HTMLElement;
    expect(details.textContent).not.toContain('Duração');
    expect(details.textContent).not.toContain('60 min');
    expect(details.querySelector('.metrics .share-workout')?.textContent).toContain('Compartilhar treino');
    expect(details.querySelector('.metrics')?.textContent).not.toContain('Séries');

    await fixture.componentInstance.toggleWorkout(cardio);
    fixture.detectChanges();
    details = fixture.nativeElement.querySelector('.history-details') as HTMLElement;
    expect(details.textContent).toContain('Duração');
    expect(details.textContent).toContain('25 min');
    expect(details.querySelector('.metrics .share-workout')).not.toBeNull();
    const summaries = Array.from(fixture.nativeElement.querySelectorAll('.history-summary')) as HTMLElement[];
    expect(summaries.some(summary => /corrida\s+·\s+25 min/.test(summary.textContent ?? ''))).toBeTrue();
  });

  it('creates a share link and explains exactly what it contains', async () => {
    const sync = TestBed.inject(SyncService);
    sync.userName.set('Ana');
    sync.online.set(true);
    spyOn(TestBed.inject(WorkoutShareService), 'publish').and.resolveTo('share-id');
    const fixture = TestBed.createComponent(HistoryPage);
    await fixture.componentInstance.toggleWorkout(strength);
    fixture.detectChanges();
    await fixture.componentInstance.shareWorkout(strength);
    fixture.detectChanges();
    const details = fixture.nativeElement.querySelector('.share-details') as HTMLElement;
    expect(details.textContent).toContain('data e hora, exercícios, séries e cargas');
    expect(details.textContent).toContain('Notas e fotos não são compartilhadas');
    expect(details.querySelector('input')?.value).toContain('/shared-workout/share-id');
  });

  it('reports that sharing requires sign-in and internet', async () => {
    const sync = TestBed.inject(SyncService);
    sync.userName.set(null);
    sync.online.set(false);
    const publish = spyOn(TestBed.inject(WorkoutShareService), 'publish');
    const fixture = TestBed.createComponent(HistoryPage);
    await fixture.componentInstance.shareWorkout(strength);
    expect(publish).not.toHaveBeenCalled();
    expect(fixture.componentInstance.shareError()).toContain('Entre na sua conta');
  });
});
