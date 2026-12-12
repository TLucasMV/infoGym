import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { WorkoutStore } from '../../core/workout-store.service';
import { LibraryPage } from './library';

describe('Library exercise editor', () => {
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
