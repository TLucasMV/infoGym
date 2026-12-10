import { TestBed } from '@angular/core/testing';
import { WorkoutStore } from '../../core/workout-store.service';
import { CatalogShareService } from '../../core/catalog-share.service';
import { SyncService } from '../../core/sync.service';
import { CatalogsPage } from './catalogs';

describe('spreadsheet GIF selection', () => {
  it('imports the chosen GIF only on selected exercises and permits removing it', async () => {
    const save = jasmine.createSpy('importCatalog').and.resolveTo({
      id: 'catalog', name: 'Catalog', gymNames: [], exerciseIds: [], order: 0, createdAt: ''
    });
    TestBed.configureTestingModule({ providers: [
      { provide: WorkoutStore, useValue: { importCatalog: save } },
      { provide: CatalogShareService, useValue: {} },
      { provide: SyncService, useValue: {} }
    ] });
    const page = TestBed.runInInjectionContext(() => new CatalogsPage());
    page.name.set('Catalog');
    page.imported.set([
      { exercise: { name: 'One', muscleGroups: ['chest'], movement: 'push' }, selected: true },
      { exercise: { name: 'Two', muscleGroups: ['chest'], movement: 'push' }, selected: false }
    ]);
    page.setImportedGif(0, 'data:image/gif;base64,R0lGODlh');
    page.setImportedGif(1, 'data:image/gif;base64,R0lGODlh');
    await page.save();
    const imported = save.calls.mostRecent().args[2];
    expect(imported.length).toBe(1);
    expect(imported[0].imageDataUrl).toBe('data:image/gif;base64,R0lGODlh');
    page.setImportedGif(0, undefined);
    expect(page.imported()[0].exercise.imageDataUrl).toBeUndefined();
  });
});
