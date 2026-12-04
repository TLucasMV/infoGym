import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Workout } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { WorkoutPage } from './workout';

describe('WorkoutPage exercise entry', () => {
  let page: WorkoutPage;
  let store: WorkoutStore;
  let workout: Workout;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [WorkoutPage], providers: [provideRouter([])] });
    store = TestBed.inject(WorkoutStore);
    store.trainingGroups.set([
      { id: 'group', name: 'Peito', regions: ['Superior', 'Inferior'], createdAt: '2025-01-01' }
    ]);
    store.exercises.set([
      {
        id: 'exercise', name: 'Supino', trainingGroupIds: ['group'],
        targetRegions: ['Superior'], muscleGroups: ['chest'], movement: 'push'
      }
    ]);
    workout = {
      id: 'workout', gymId: 'gym', kind: 'strength', trainingGroupIds: ['group'],
      startedAt: '2025-01-01', updatedAt: '2025-01-01', status: 'active',
      exercises: [{
        id: 'entry', exerciseId: 'exercise', sets: [], note: '', seriesCount: 3, maxWeight: null
      }],
      note: '', imageIds: []
    };
    page = TestBed.runInInjectionContext(() => new WorkoutPage());
    page.localWorkout.set(workout);
  });

  it('blocks adding another exercise and finishing until required fields are filled', async () => {
    const save = spyOn(store, 'saveWorkout');
    const dialog = document.createElement('dialog');
    const show = spyOn(dialog, 'showModal');

    page.openExercisePicker();
    await page.addExercise('exercise');
    await page.finishWorkout(dialog);

    expect(page.showExercisePicker()).toBeFalse();
    expect(page.localWorkout()?.exercises.length).toBe(1);
    expect(page.entryError()).toContain('Supino');
    expect(show).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows the finish warning when a valid exercise leaves regions unworked', async () => {
    workout.exercises[0].maxWeight = 0;
    page.localWorkout.set({ ...workout });
    const dialog = document.createElement('dialog');
    const show = spyOn(dialog, 'showModal');

    await page.finishWorkout(dialog);

    expect(show).toHaveBeenCalled();
    expect(page.missing()[0].regions).toEqual(['Inferior']);
  });

  it('applies the shared modal layout to the finish dialog', () => {
    const fixture = TestBed.createComponent(WorkoutPage);
    fixture.componentInstance.localWorkout.set(workout);
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    const actions = dialog.querySelector('.dialog-actions') as HTMLElement;
    dialog.showModal();
    try {
      expect(getComputedStyle(actions).display).toBe('grid');
      expect(parseFloat(getComputedStyle(dialog).borderRadius)).toBeGreaterThan(0);
      expect(getComputedStyle(dialog, '::backdrop').backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    } finally {
      dialog.close();
      fixture.destroy();
    }
  });
});
