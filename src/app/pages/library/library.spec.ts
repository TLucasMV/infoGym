import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { essencialCatalogId, WorkoutStore } from '../../core/workout-store.service';
import { PersonalEssentialService } from '../../core/personal-essential.service';
import { LibraryPage } from './library';

describe('Library exercise editor', () => {
  it('saves an edit to the personal copy instead of the starter catalog', async () => {
    TestBed.configureTestingModule({
      imports: [LibraryPage],
      providers: [provideRouter([]), {
        provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ catalogId: essencialCatalogId }) } }
      }]
    });
    const store = TestBed.inject(WorkoutStore);
    const original = {
      id: 'frango-essencial-exercise-1', name: 'Supino', trainingGroupIds: ['group'],
      targetRegions: ['Superior'], muscleGroups: ['chest' as const], movement: 'push' as const
    };
    const personalService = TestBed.inject(PersonalEssentialService);
    const personalExercise = {
      ...original, id: personalService.exerciseId(7, original.id), trainingGroupIds: [personalService.groupId(7, 'group')]
    };
    const catalog = {
      id: essencialCatalogId, name: 'Frango Essencial', gymNames: [], exerciseIds: [original.id], order: 1, createdAt: ''
    };
    const personal = {
      ...catalog, id: 'personal', name: 'Frango Essencial: Ana', exerciseIds: [personalExercise.id], order: 0
    };
    store.trainingGroups.set([
      { id: 'group', name: 'Peito', regions: ['Superior'], createdAt: '' },
      { id: personalExercise.trainingGroupIds[0], name: 'Peito', regions: ['Superior'], createdAt: '' }
    ]);
    store.exercises.set([original, personalExercise]);
    store.catalogs.set([catalog, personal]);
    spyOn(personalService, 'ensure').and.resolveTo({ catalog: personal, userId: 7 });
    const save = spyOn(store, 'saveExercise').and.resolveTo();
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    spyOn(window, 'scrollTo');
    const fixture = TestBed.createComponent(LibraryPage);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.editExercise(original);
    page.name.set('Meu supino');
    await page.saveExercise();
    expect(save).toHaveBeenCalledWith(jasmine.objectContaining({
      id: personalExercise.id, name: 'Meu supino', trainingGroupIds: personalExercise.trainingGroupIds
    }), { catalogId: personal.id, optional: false });
    expect(page.catalogId()).toBe(personal.id);
  });

  it('edits the optional setting inside the form and does not save when cancelled', async () => {
    TestBed.configureTestingModule({
      imports: [LibraryPage],
      providers: [provideRouter([]), {
        provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ catalogId: 'catalog' }) } }
      }]
    });
    const store = TestBed.inject(WorkoutStore);
    const exercise = {
      id: 'exercise', name: 'Supino', trainingGroupIds: ['group'],
      targetRegions: ['Superior'], muscleGroups: ['chest' as const], movement: 'push' as const
    };
    store.trainingGroups.set([{ id: 'group', name: 'Peito', regions: ['Superior'], createdAt: '' }]);
    store.exercises.set([exercise]);
    store.catalogs.set([{
      id: 'catalog', name: 'Treino', gymNames: [], exerciseIds: [exercise.id], order: 0, createdAt: ''
    }]);
    const save = spyOn(store, 'saveExercise').and.resolveTo();
    spyOn(window, 'scrollTo');
    const fixture = TestBed.createComponent(LibraryPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('.library-card')?.textContent).not.toContain('Marcar opcional');
    (page.querySelector('.library-card button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const checkbox = page.querySelector('.optional-setting input') as HTMLInputElement;
    expect(checkbox.checked).toBeFalse();
    checkbox.click();
    fixture.detectChanges();
    (page.querySelector('.form-actions .secondary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(save).not.toHaveBeenCalled();
    (page.querySelector('.library-card button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const reopened = page.querySelector('.optional-setting input') as HTMLInputElement;
    expect(reopened.checked).toBeFalse();
    reopened.click();
    fixture.detectChanges();
    await fixture.componentInstance.saveExercise();
    expect(save).toHaveBeenCalledWith(jasmine.objectContaining({ id: exercise.id }),
      { catalogId: 'catalog', optional: true });
  });
});
