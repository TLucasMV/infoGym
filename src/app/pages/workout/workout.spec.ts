import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Exercise, Workout } from '../../core/models';
import { essencialCatalogId, WorkoutStore } from '../../core/workout-store.service';
import { PersonalEssentialService } from '../../core/personal-essential.service';
import { legacyTrainingGroups } from '../../core/seed-data';
import { getDatabase } from '../../core/database';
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

  it('initially shows the highest-priority catalog and lets the user change it', async () => {
      store.catalogs.set([
        { id: 'first', name: 'Primeiro', gymNames: [], exerciseIds: ['a'], order: 0, createdAt: '' },
        { id: 'second', name: 'Segundo', gymNames: [], exerciseIds: ['b'], order: 1, createdAt: '' }
      ]);
      store.exercises.set([
        { id: 'a', name: 'A', trainingGroupIds: ['group'], muscleGroups: ['chest'], movement: 'push' },
        { id: 'b', name: 'B', trainingGroupIds: ['group'], muscleGroups: ['chest'], movement: 'push' }
      ]);
      const fixture = TestBed.createComponent(WorkoutPage);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('.selected-catalog')?.textContent).toContain('Primeiro');
      expect(root.querySelector('.catalog-picker')).toBeNull();
      (root.querySelector('[aria-label="Trocar catálogo"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      const choices = root.querySelectorAll<HTMLButtonElement>('.catalog-option');
      expect(choices.length).toBe(2);
      choices[1].click();
      fixture.detectChanges();
      expect(fixture.componentInstance.selectedCatalog()).toBe('second');
      expect(root.querySelector('.selected-catalog')?.textContent).toContain('Segundo');
      expect(root.querySelector('.catalog-picker')).toBeNull();
      expect(root.querySelector('.catalog-link')?.textContent).toContain('Gerenciar catálogos');
  });

  it('only offers groups represented by exercises in the selected catalog', async () => {
    store.trainingGroups.update(groups => [...groups,
      { id: 'back', name: 'Costas', regions: ['Dorsal'], createdAt: '' },
      { id: 'legs', name: 'Pernas', regions: ['Quadríceps'], createdAt: '' }
    ]);
    store.exercises.set([
      { id: 'chest', name: 'Supino', trainingGroupIds: ['group'], muscleGroups: ['chest'], movement: 'push' },
      { id: 'row', name: 'Remada', trainingGroupIds: ['back'], muscleGroups: ['upper-back'], movement: 'pull' }
    ]);
    store.catalogs.set([
      { id: 'first', name: 'Um', gymNames: [], exerciseIds: ['chest'], order: 0, createdAt: '' },
      { id: 'second', name: 'Dois', gymNames: [], exerciseIds: ['row'], order: 1, createdAt: '' }
    ]);
    const fixture = TestBed.createComponent(WorkoutPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.availableGroups().map(group => group.name)).toEqual(['Peito']);
    fixture.componentInstance.selectCatalog('second');
    expect(fixture.componentInstance.availableGroups().map(group => group.name)).toEqual(['Costas']);
    fixture.componentInstance.localWorkout.set({
      id: 'active', gymId: '', catalogId: 'second', kind: 'strength', status: 'active',
      trainingGroupIds: ['back', 'legs'], startedAt: '', updatedAt: '', exercises: [], note: '', imageIds: []
    });
    expect(fixture.componentInstance.activeTrainingGroups().map(group => group.name)).toEqual(['Costas']);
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

  it('moves an active starter workout to the personal copy before adding an exercise', async () => {
    const service = TestBed.inject(PersonalEssentialService);
    const copyGroup = service.groupId(7, 'group');
    const copyExercise = service.exerciseId(7, 'exercise');
    const catalog = {
      id: 'personal', name: 'Frango Essencial: Ana', gymNames: [], exerciseIds: [copyExercise], order: 0, createdAt: ''
    };
    spyOn(service, 'ensure').and.resolveTo({ catalog, userId: 7 });
    store.trainingGroups.update(groups => [...groups, {
      id: copyGroup, name: 'Peito', regions: ['Superior'], createdAt: ''
    }]);
    store.exercises.update(items => [...items, {
      ...items[0], id: copyExercise, trainingGroupIds: [copyGroup]
    }]);
    workout.catalogId = essencialCatalogId;
    workout.exercises[0].maxWeight = 20;
    spyOn(store, 'saveWorkout').and.resolveTo();
    const add = spyOn(store, 'addExercise').and.resolveTo({
      id: 'new', name: 'Novo', trainingGroupIds: [copyGroup],
      targetRegions: ['Superior'], muscleGroups: ['chest'], movement: 'push'
    });
    const addToWorkout = spyOn(page, 'addExercise').and.resolveTo();
    page.newExerciseName.set('Novo');
    page.newExerciseGroup.set('group');
    page.newExerciseRegion.set('Superior');
    await page.createExerciseInWorkout();
    expect(page.localWorkout()?.catalogId).toBe(catalog.id);
    expect(page.localWorkout()?.trainingGroupIds).toEqual([copyGroup]);
    expect(page.localWorkout()?.exercises[0].exerciseId).toBe(copyExercise);
    expect(add).toHaveBeenCalledWith('Novo', ['chest'], 'push', '', [copyGroup], ['Superior'],
      undefined, catalog.id, undefined);
    expect(addToWorkout).toHaveBeenCalledWith('new');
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
    expect(page.expandedGroupIds().has('group')).toBeTrue();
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
    expect(page.expandedGroupIds().has('back')).toBeTrue();
    expect(page.exerciseSections().map(section => [section.name, section.entries.map(item => item.entry.id)]))
      .toEqual([['Peito', ['entry']], ['Costas', [added.id]]]);
    page.openExercisePicker();
    expect(page.expandedEntryId()).toBe(added.id);
  });

  it('adds groups collapsed and expands their exercises only when requested', async () => {
    store.trainingGroups.update(groups => [...groups,
      { id: 'back', name: 'Costas', regions: ['Dorsal'], createdAt: '' }]);
    spyOn(store, 'saveWorkout').and.resolveTo();
    const fixture = TestBed.createComponent(WorkoutPage);
    const component = fixture.componentInstance;
    component.localWorkout.set(workout);
    fixture.detectChanges();
    await component.toggleActiveGroup('back');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const sections = root.querySelectorAll<HTMLElement>('.exercise-section');
    expect(sections.length).toBe(2);
    const back = sections[1];
    const toggle = back.querySelector<HTMLButtonElement>('.exercise-section-toggle')!;
    expect(back.getAttribute('aria-label')).toBe('Costas');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(back.querySelector('.empty-group')).toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(back.textContent).toContain('Nenhum exercício adicionado');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    component.toggleExerciseSection('back');
    await component.toggleActiveGroup('back');
    await component.toggleActiveGroup('back');
    expect(component.expandedGroupIds().has('back')).toBeFalse();
  });

  it('groups picker options by muscle group and region, with images and search', () => {
    const exercises: Exercise[] = [
      { id: 'lower', name: 'Supino reto', trainingGroupIds: ['group'], targetRegions: ['Inferior'],
        muscleGroups: ['chest'], movement: 'push' },
      { id: 'upper-z', name: 'Supino inclinado', trainingGroupIds: ['group'], targetRegions: ['Superior'],
        muscleGroups: ['chest'], movement: 'push', imageDataUrl: 'data:image/png;base64,AA==' },
      { id: 'upper-a', name: 'Crucifixo', trainingGroupIds: ['group', 'back'], targetRegions: ['Superior', 'Dorsal'],
        muscleGroups: ['chest'], movement: 'push' },
      { id: 'none', name: 'Outro', trainingGroupIds: ['back'], targetRegions: [],
        muscleGroups: ['upper-back'], movement: 'pull' },
      { id: 'hidden', name: 'Fora do catálogo', trainingGroupIds: ['group'], targetRegions: ['Superior'],
        muscleGroups: ['chest'], movement: 'push' }
    ];
    store.trainingGroups.update(groups => [...groups,
      { id: 'back', name: 'Costas', regions: ['Dorsal'], createdAt: '' }]);
    store.exercises.set(exercises);
    store.catalogs.set([{
      id: 'catalog', name: 'Treino', gymNames: [], exerciseIds: exercises.slice(0, 4).map(item => item.id),
      order: 0, createdAt: ''
    }]);
    const fixture = TestBed.createComponent(WorkoutPage);
    const component = fixture.componentInstance;
    component.localWorkout.set({ ...workout, catalogId: 'catalog', trainingGroupIds: ['group', 'back'], exercises: [] });
    component.showExercisePicker.set(true);
    fixture.detectChanges();
    const groups = component.exerciseOptionsByGroup();
    expect(groups.map(group => group.name)).toEqual(['Peito', 'Costas']);
    expect(groups[1].regions.map(region => [region.name, region.exercises.map(item => item.id)]))
      .toEqual([['Dorsal', ['upper-a']], ['', ['none']]]);
    expect(groups[0].regions.map(region => [region.name, region.exercises.map(item => item.id)]))
      .toEqual([['Superior', ['upper-a', 'upper-z']], ['Inferior', ['lower']]]);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector<HTMLImageElement>('img.exercise-option-image')?.alt).toBe('');
    expect(root.querySelector('img.exercise-option-image')?.getAttribute('src')).toContain('data:image/png');
    expect(root.textContent).not.toContain('Fora do catálogo');
    component.exerciseGroupFilter.set('back');
    expect(component.exerciseOptionsByGroup().map(group => group.name)).toEqual(['Costas']);
    component.exerciseGroupFilter.set('');
    component.exerciseQuery.set('reto');
    fixture.detectChanges();
    expect(component.exerciseOptionsByGroup().map(group => group.name)).toEqual(['Peito']);
    expect(root.querySelectorAll('.exercise-option').length).toBe(1);
    expect(root.querySelector('.exercise-option-placeholder')).not.toBeNull();
  });

  it('prioritizes unfinished groups and filters exercises in a modal picker', () => {
    store.trainingGroups.set([
      { id: 'group', name: 'Peito', regions: ['Superior'], createdAt: '' },
      { id: 'back', name: 'Costas', regions: ['Dorsal'], createdAt: '' }
    ]);
    store.exercises.update(items => [...items, {
      id: 'row', name: 'Remada', trainingGroupIds: ['back'], targetRegions: ['Dorsal'],
      muscleGroups: ['upper-back'], movement: 'pull'
    }]);
    workout.exercises[0].maxWeight = 20;
    workout.trainingGroupIds = ['group', 'back'];
    const fixture = TestBed.createComponent(WorkoutPage);
    const component = fixture.componentInstance;
    component.localWorkout.set({ ...workout });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(component.exerciseSections().map(section => section.id)).toEqual(['back', 'group']);
    (root.querySelector('.add-exercise') as HTMLButtonElement).click();
    fixture.detectChanges();
    const dialog = root.querySelector<HTMLDialogElement>('.exercise-picker-dialog')!;
    expect(dialog.open).toBeTrue();
    expect(component.exerciseOptionsByGroup().map(group => group.id)).toEqual(['back', 'group']);
    component.exerciseGroupFilter.set('group');
    fixture.detectChanges();
    expect(component.exerciseOptionsByGroup().map(group => group.id)).toEqual(['group']);
    (dialog.querySelector('[aria-label="Fechar"]') as HTMLButtonElement).click();
    expect(dialog.open).toBeFalse();
    expect(component.exerciseGroupFilter()).toBe('');
    fixture.destroy();
  });

  it('opens a group-scoped picker with matching priorities and defaults new exercises to that group', () => {
    store.trainingGroups.update(groups => [...groups,
      { id: 'back', name: 'Costas', regions: ['Dorsal'], createdAt: '' }]);
    store.exercises.update(items => [...items, {
      id: 'row', name: 'Remada', trainingGroupIds: ['back'], targetRegions: ['Dorsal'],
      muscleGroups: ['upper-back'], movement: 'pull'
    }]);
    workout.trainingGroupIds = ['group', 'back'];
    workout.exercises = [];
    const fixture = TestBed.createComponent(WorkoutPage);
    const component = fixture.componentInstance;
    component.localWorkout.set({ ...workout });
    component.expandedGroupIds.set(new Set(['back']));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    (root.querySelector('[aria-label="Adicionar exercício para Costas"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const dialog = root.querySelector<HTMLDialogElement>('.exercise-picker-dialog')!;
    expect(dialog.open).toBeTrue();
    expect(dialog.textContent).toContain('Costas');
    expect(dialog.querySelector('.focus-tip')?.textContent).toContain('Dorsal');
    expect(dialog.querySelector('.focus-tip')?.textContent).not.toContain('Superior');
    expect(component.exerciseOptionsByGroup().map(group => group.id)).toEqual(['back']);
    expect(dialog.querySelector('select')).toBeNull();
    (dialog.querySelector('.quick-create') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.newExerciseGroup()).toBe('back');
    expect(dialog.querySelector('.quick-exercise-form')?.textContent).toContain('Costas');
    expect(dialog.querySelector('.quick-exercise-form')?.textContent).not.toContain('Peito');
    (dialog.querySelector('[aria-label="Fechar"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    (root.querySelector('.add-exercise') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.exerciseGroupFilter()).toBe('');
    expect(component.exerciseOptionsByGroup().map(group => group.id)).toEqual(['group', 'back']);
    expect(dialog.querySelector('select')).not.toBeNull();
    fixture.destroy();
  });

  it('blocks opening a group picker while an exercise is incomplete', () => {
    const fixture = TestBed.createComponent(WorkoutPage);
    const component = fixture.componentInstance;
    component.localWorkout.set({ ...workout });
    component.expandedGroupIds.set(new Set(['group']));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    (root.querySelector('[aria-label="Adicionar exercício para Peito"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(root.querySelector<HTMLDialogElement>('.exercise-picker-dialog')?.open).toBeFalse();
    expect(component.entryError()).toContain('Supino');
    fixture.destroy();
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

  it('shows the suggested exercise image only when one is available', () => {
    workout.exercises[0].maxWeight = 20;
    const suggestedExercise: Exercise = { ...store.exercises()[0], name: 'Crucifixo', imageDataUrl: 'data:image/png;base64,AA==' };
    const suggestion = {
      group: store.trainingGroups()[0], regions: ['Inferior'], nextGroup: false,
      exercise: suggestedExercise
    };
    spyOn(store, 'nextWorkoutExercise').and.returnValue(suggestion);
    const fixture = TestBed.createComponent(WorkoutPage);
    fixture.componentInstance.localWorkout.set({ ...workout });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.add-exercise')!.compareDocumentPosition(root.querySelector('.next-exercise')!) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root.querySelector('.next-exercise img')?.getAttribute('src')).toBe(suggestion.exercise.imageDataUrl);
    suggestion.exercise.imageDataUrl = undefined;
    fixture.componentInstance.localWorkout.set({ ...workout });
    fixture.detectChanges();
    expect(root.querySelector('.next-exercise img')).toBeNull();
  });

  it('shows a matching legacy exercise as the previous result', () => {
    store.workouts.set([{
      ...workout, status: 'completed', endedAt: '2025-01-01',
      exercises: [{ ...workout.exercises[0], exerciseId: 'incline-dumbbell-press', maxWeight: 12 }]
    }]);

    expect(page.exerciseHistory('catalog-incline-dumbbell-press')).toEqual({
      lastWeight: 12, lastSets: 3, lastDate: '2025-01-01', personalRecord: 12
    });
  });

  it('calculates the last recorded load and PR from completed workouts and sets only', () => {
    store.workouts.set([
      { ...workout, id: 'old', status: 'completed', startedAt: '2025-01-01', endedAt: '2025-01-01',
        exercises: [{ id: 'old-entry', exerciseId: 'exercise', note: '', sets: [
          { id: 'done', weight: 50, reps: 8, completed: true },
          { id: 'unfinished', weight: 500, reps: 8, completed: false }
        ] }] },
      { ...workout, id: 'recent', status: 'completed', startedAt: '2025-01-02', endedAt: '2025-01-02',
        exercises: [{ id: 'recent-entry', exerciseId: 'exercise', note: '', sets: [], seriesCount: 2, maxWeight: 0 }] },
      { ...workout, id: 'incomplete', status: 'completed', startedAt: '2025-01-03', endedAt: '2025-01-03',
        exercises: [{ id: 'incomplete-entry', exerciseId: 'exercise', note: '', sets: [], seriesCount: null, maxWeight: 900 }] },
      { ...workout, id: 'active', exercises: [
        { id: 'active-entry', exerciseId: 'exercise', note: '', sets: [], seriesCount: 3, maxWeight: 1000 }
      ] }
    ]);
    expect(page.exerciseHistory('exercise')).toEqual({
      lastWeight: 0, lastSets: 2, lastDate: '2025-01-02', personalRecord: 50
    });
    expect(page.exerciseHistory('unseen').lastWeight).toBeNull();
  });

  it('shows last load and PR near the weight input in the active theme color', () => {
    store.workouts.set([{ ...workout, id: 'past', status: 'completed', endedAt: '2025-01-01',
      exercises: [{ ...workout.exercises[0], maxWeight: 20 }] }]);
    const fixture = TestBed.createComponent(WorkoutPage);
    const component = fixture.componentInstance;
    component.localWorkout.set(workout);
    component.expandedGroupIds.set(new Set(['group']));
    component.expandedEntryId.set('entry');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const history = root.querySelector<HTMLElement>('.exercise-history')!;
    expect(history.textContent).toContain('Último: 20 kg');
    expect(history.textContent).toContain('Recorde (PR): 20 kg');
    expect(history.textContent!.indexOf('Recorde (PR)')).toBeLessThan(history.textContent!.indexOf('Último:'));
    expect(root.querySelector('input[placeholder="Ex.: 20"]')).not.toBeNull();
    history.style.setProperty('--red-bright', 'rgb(1, 2, 3)');
    expect(getComputedStyle(history).color).toBe('rgb(1, 2, 3)');
  });

  it('starts new exercises with three sets and adjusts them without changing the weight', async () => {
    workout.exercises = [];
    page.localWorkout.set(workout);
    spyOn(store, 'saveWorkout').and.resolveTo();
    spyOn(page, 'queueSave');
    await page.addExercise('exercise');
    const entry = page.localWorkout()!.exercises[0];
    expect(entry.seriesCount).toBe(3);
    expect(entry.maxWeight).toBeNull();
    page.adjustSeries(entry, 1);
    expect(entry.seriesCount).toBe(4);
    page.adjustSeries(entry, -1);
    page.adjustSeries(entry, -1);
    page.adjustSeries(entry, -1);
    page.adjustSeries(entry, -1);
    expect(entry.seriesCount).toBe(1);
    expect(entry.maxWeight).toBeNull();
  });

  it('shows n/a kg for an exercise with no previous records', () => {
    const fixture = TestBed.createComponent(WorkoutPage);
    fixture.componentInstance.localWorkout.set(workout);
    spyOn(fixture.componentInstance, 'queueSave');
    fixture.componentInstance.expandedGroupIds.set(new Set(['group']));
    fixture.componentInstance.expandedEntryId.set('entry');
    fixture.detectChanges();
    const history = fixture.nativeElement.querySelector('.exercise-history') as HTMLElement;
    expect(history.textContent).toContain('Recorde (PR): n/a kg');
    expect(history.textContent).toContain('Último: n/a kg');
    const decrease = fixture.nativeElement.querySelector('button[aria-label="Diminuir séries"]') as HTMLButtonElement;
    const increase = fixture.nativeElement.querySelector('button[aria-label="Aumentar séries"]') as HTMLButtonElement;
    increase.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.localWorkout()!.exercises[0].seriesCount).toBe(4);
    decrease.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.localWorkout()!.exercises[0].seriesCount).toBe(3);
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
    const dialog = fixture.nativeElement.querySelector('dialog[aria-labelledby="finish-title"]') as HTMLDialogElement;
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

  it('offers cancellation in both locations, even with an incomplete exercise', () => {
    const fixture = TestBed.createComponent(WorkoutPage);
    fixture.componentInstance.localWorkout.set(workout);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const dialog = root.querySelector<HTMLDialogElement>('dialog[aria-labelledby="cancel-title"]')!;
    const buttons = root.querySelectorAll<HTMLButtonElement>('button[aria-label="Cancelar treino"], button.cancel-workout');
    expect(buttons.length).toBe(2);
    buttons[0].click();
    expect(dialog.open).toBeTrue();
    expect(fixture.componentInstance.entryError()).toBe('');
    dialog.close();
    buttons[1].click();
    expect(dialog.open).toBeTrue();
    dialog.close();
    fixture.destroy();
  });

  it('waits for pending saves before deleting a canceled workout and clears the timer', async () => {
    let finishSave!: () => void;
    const save = spyOn(store, 'saveWorkout').and.callFake(() => new Promise<void>(resolve => { finishSave = resolve; }));
    const remove = spyOn(store, 'deleteWorkout').and.resolveTo();
    const dialog = document.createElement('dialog');
    spyOn(dialog, 'close');
    jasmine.clock().install();
    try {
      const saving = page.commit();
      page.queueSave();
      const cancel = page.cancelWorkout(dialog);
      await Promise.resolve();
      expect(remove).not.toHaveBeenCalled();
      await page.addExercise('exercise');
      await page.commit();
      page.queueSave();
      expect(save).toHaveBeenCalledTimes(1);
      finishSave();
      await saving;
      await cancel;
      jasmine.clock().tick(400);
      expect(remove).toHaveBeenCalledOnceWith(workout.id);
      expect(save).toHaveBeenCalledTimes(1);
      expect(page.localWorkout()).toBeNull();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('keeps the active workout and reports deletion failures', async () => {
    spyOn(store, 'deleteWorkout').and.rejectWith(new Error('offline storage failed'));
    spyOn(console, 'error');
    const queueSave = spyOn(page, 'queueSave');
    const dialog = document.createElement('dialog');
    await page.cancelWorkout(dialog);
    expect(page.localWorkout()).toBe(workout);
    expect(page.cancelError()).toContain('Não foi possível cancelar');
    expect(queueSave).toHaveBeenCalled();
  });

  it('deletes the canceled workout and its photos with sync tombstones', async () => {
    const db = await getDatabase();
    const canceled = { ...workout, id: 'cancel-test-workout', exercises: [], imageIds: ['cancel-test-image'] };
    const imageId = canceled.imageIds[0];
    try {
      await store.saveWorkout(canceled);
      await db.put('images', {
        id: imageId, workoutId: canceled.id, name: 'photo', mimeType: 'image/png',
        blob: new Blob(['image']), createdAt: ''
      });
      page.localWorkout.set(canceled);
      const dialog = document.createElement('dialog');
      spyOn(dialog, 'close');
      await page.cancelWorkout(dialog);
      expect(await db.get('workouts', canceled.id)).toBeUndefined();
      expect(await db.get('images', imageId)).toBeUndefined();
      expect((await db.get('syncQueue', `workout:${canceled.id}`))?.deleted).toBeTrue();
      expect((await db.get('syncQueue', `image:${imageId}`))?.deleted).toBeTrue();
      expect(store.completedWorkouts().some(item => item.id === canceled.id)).toBeFalse();
    } finally {
      await db.delete('workouts', canceled.id);
      await db.delete('images', imageId);
      await db.delete('syncQueue', `workout:${canceled.id}`);
      await db.delete('syncQueue', `image:${imageId}`);
    }
  });
});
