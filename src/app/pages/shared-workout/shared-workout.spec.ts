import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { SyncService } from '../../core/sync.service';
import { SharedWorkout, WorkoutShareService } from '../../core/workout-share.service';
import { WorkoutStore } from '../../core/workout-store.service';
import { SharedWorkoutPage } from './shared-workout';

describe('shared workout page', () => {
  const share: SharedWorkout = {
    id: 'share-id', ownerId: 1, ownerName: 'Ana',
    content: {
      kind: 'strength', catalogName: 'Treino', startedAt: '2025-01-01T09:30:00Z', endedAt: '2025-01-01T10:00:00Z',
      groups: [{ id: 'group', name: 'Peito', regions: ['Superior'] }], trainingGroupIds: ['group'],
      exercises: [{
        exercise: { id: 'exercise', name: 'Supino', trainingGroupIds: ['group'], targetRegions: ['Superior'],
          muscleGroups: ['chest'], movement: 'push', equipment: null, equipmentCategory: null },
        seriesCount: 3, maxWeight: 40
      }],
      cardio: null
    }
  };
  const sync = {
    userName: signal<string | null>(null), userId: signal<number | null>(null),
    initializing: signal(false), online: signal(true)
  };
  const shares = {
    get: jasmine.createSpy('get').and.resolveTo(share),
    startCopy: jasmine.createSpy('startCopy').and.resolveTo(),
    revoke: jasmine.createSpy('revoke').and.resolveTo()
  };

  beforeEach(() => {
    sync.userName.set(null);
    sync.userId.set(null);
    sync.online.set(true);
    shares.get.calls.reset();
    shares.startCopy.calls.reset();
    shares.revoke.calls.reset();
    TestBed.configureTestingModule({
      imports: [SharedWorkoutPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ shareId: 'share-id' }) } } },
        { provide: SyncService, useValue: sync },
        { provide: WorkoutShareService, useValue: shares }
      ]
    });
    TestBed.inject(WorkoutStore).ready.set(true);
  });

  it('requires sign-in and preserves the link for after login', () => {
    const fixture = TestBed.createComponent(SharedWorkoutPage);
    fixture.detectChanges();
    const login = fixture.nativeElement.querySelector('a[href^="/login"]') as HTMLAnchorElement;
    expect(login.getAttribute('href')).toContain('returnUrl=%2Fshared-workout%2Fshare-id');
    expect(shares.get).not.toHaveBeenCalled();
  });

  it('shows the shared values and starts an independent workout', async () => {
    sync.userName.set('Bia');
    sync.userId.set(2);
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    const fixture = TestBed.createComponent(SharedWorkoutPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Supino');
    expect(fixture.nativeElement.textContent).toContain('3 séries · 40 kg');
    expect(fixture.nativeElement.textContent).toContain('data e hora de início');
    await fixture.componentInstance.start();
    expect(shares.startCopy).toHaveBeenCalledOnceWith(share.content);
    expect(navigate).toHaveBeenCalledWith('/workout');
  });

  it('lets only the owner revoke the link', async () => {
    sync.userName.set('Ana');
    sync.userId.set(1);
    const fixture = TestBed.createComponent(SharedWorkoutPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Desativar link');
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    dialog.showModal();
    await fixture.componentInstance.revoke(dialog);
    fixture.detectChanges();
    expect(shares.revoke).toHaveBeenCalledOnceWith('share-id');
    expect(fixture.nativeElement.textContent).toContain('Link desativado');
  });
});
