import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Workout } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { legacyTrainingGroups } from '../../core/seed-data';
import { WorkoutPage } from './workout';

describe('WorkoutPage catalog selection', () => {
  let store: WorkoutStore;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [WorkoutPage], providers: [provideRouter([])] });
    store = TestBed.inject(WorkoutStore);
    store.trainingGroups.set([
      { id: 'group', name: 'Peito', regions: ['Superior'], createdAt: '2025-01-01' }
    ]);
    store.ready.set(true);
  });

  it('starts with the chosen catalog without asking which listed gym was visited', async () => {
    const catalog = {
      id: 'one', name: 'Treino', gymNames: ['Motion Fit', 'Smart Fit'],
      exerciseIds: ['exercise'], order: 0, createdAt: '2025-01-01'
    };
    store.catalogs.set([catalog]);
    store.exercises.set([{
      id: 'exercise', name: 'Supino', trainingGroupIds: ['group'],
      targetRegions: ['Superior'], muscleGroups: ['chest'], movement: 'push'
    }]);
    const fixture = TestBed.createComponent(WorkoutPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(fixture.nativeElement.textContent).toContain('Motion Fit');
    expect(fixture.nativeElement.textContent).toContain('Smart Fit');
    expect(fixture.nativeElement.querySelector('select')).toBeNull();
    expect(page.selectedCatalog()).toBe('one');
    page.selectedTrainingGroups.set(new Set(['group']));
    const start = spyOn(store, 'startWorkout').and.resolveTo({
      id: 'workout', gymId: '', catalogId: 'one', catalogName: 'Treino', kind: 'strength', trainingGroupIds: ['group'],
      startedAt: '2025-01-01', updatedAt: '2025-01-01', status: 'active',
      exercises: [], note: '', imageIds: []
    });
    await page.startWorkout();
    expect(start).toHaveBeenCalledWith('', ['group'], catalog);
  });
});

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

  it('groups entries and collapses the previous exercise when adding another', async () => {
    workout.exercises[0].maxWeight = 20;
    store.trainingGroups.update(groups => [...groups,
      { id: 'back', name: 'Costas', regions: ['Dorsal'], createdAt: '2025-01-01' }]);
    store.exercises.update(exercises => [...exercises, {
      id: 'row', name: 'Remada', trainingGroupIds: ['back'],
      targetRegions: ['Dorsal'], muscleGroups: ['upper-back'], movement: 'pull'
    }]);
    page.expandedEntryId.set('entry');
    spyOn(store, 'saveWorkout').and.resolveTo();
    await page.addExercise('row');
    const added = page.localWorkout()!.exercises[1];
    expect(page.expandedEntryId()).toBe(added.id);
    expect(page.exerciseSections().map(section => [section.name, section.entries.map(item => item.entry.id)]))
      .toEqual([['Peito', ['entry']], ['Costas', [added.id]]]);
    page.openExercisePicker();
    expect(page.expandedEntryId()).toBe(added.id);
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

  it('shows a matching legacy exercise as the previous result', () => {
    store.workouts.set([{
      ...workout, status: 'completed', endedAt: '2025-01-01',
      exercises: [{ ...workout.exercises[0], exerciseId: 'incline-dumbbell-press', maxWeight: 12 }]
    }]);

    expect(page.exerciseHistory('catalog-incline-dumbbell-press')).toBe('Último: 3 séries · 12 kg');
  });

  it('keeps an active legacy workout group available in the group picker', () => {
    const legacy = legacyTrainingGroups[0];
    store.trainingGroups.update((groups) => [...groups, legacy]);
    page.localWorkout.set({ ...workout, trainingGroupIds: [legacy.id] });

    expect(store.selectableTrainingGroups()).not.toContain(legacy);
    expect(page.activeTrainingGroups()).toContain(legacy);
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
