import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { essencialCatalogId, WorkoutStore } from '../../core/workout-store.service';
import { PersonalEssentialService } from '../../core/personal-essential.service';
import { CatalogShareService } from '../../core/catalog-share.service';
import { catalogTemplate } from '../../core/catalog-import';
import { SyncService } from '../../core/sync.service';
import { CatalogsPage } from './catalogs';
import { UpdateGuard } from '../../core/update-guard.service';

describe('spreadsheet GIF selection', () => {
  it('imports the chosen GIF only on selected exercises and permits removing it', async () => {
    const save = jasmine.createSpy('importCatalog').and.resolveTo({
      id: 'catalog', name: 'Catalog', gymNames: [], exerciseIds: [], order: 0, createdAt: ''
    });
    TestBed.configureTestingModule({ providers: [
      provideRouter([]),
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

describe('catalog management', () => {
  const catalog = { id: 'one', name: 'Um', gymNames: [], exerciseIds: [], order: 0, createdAt: '' };
  const other = { ...catalog, id: 'two', name: 'Dois', order: 1, publishedShareId: 'share-id' };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CatalogsPage],
      providers: [
        provideRouter([]),
        { provide: SyncService, useValue: {
          userId: signal<number | null>(null),
          userName: signal<string | null>('Teste'), online: signal(true), error: signal<string | null>(null),
          syncNow: jasmine.createSpy().and.resolveTo()
        } }
      ]
    });
    TestBed.inject(WorkoutStore).catalogs.set([catalog, other]);
  });

  it('shows spreadsheet actions only when creating and a single catalog heading', () => {
    const fixture = TestBed.createComponent(CatalogsPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).not.toContain('Baixar modelo Excel');
    expect(page.querySelectorAll('.catalog').length).toBe(2);
    expect(page.textContent?.match(/Catálogos de exercícios/g)?.length).toBe(1);
    expect(page.textContent).not.toContain('Publicar');
    expect(page.querySelectorAll('.catalog-actions button').length).toBe(10);
    expect(page.querySelectorAll('[aria-label="Compartilhar catálogo"]').length).toBe(2);
    expect([...page.querySelectorAll('.priority-number')].map(item => item.textContent?.trim())).toEqual(['1', '2']);
    expect(page.querySelector('.catalog-actions button:last-child')?.textContent).toContain('Duplicar');

    fixture.componentInstance.create();
    fixture.detectChanges();
    expect(page.querySelector('.editor')?.textContent).toContain('Baixar modelo Excel');
    expect(page.querySelector('.editor')?.textContent).toContain('Importar planilha');
    fixture.componentInstance.edit(catalog);
    fixture.detectChanges();
    expect(page.querySelector('.editor')?.textContent).not.toContain('Importar planilha');
  });

  it('blocks updates while a catalog editor or operation is open', () => {
    const fixture = TestBed.createComponent(CatalogsPage);
    const guard = TestBed.inject(UpdateGuard);
    expect(guard.blocked()).toBeFalse();
    fixture.componentInstance.create();
    expect(guard.blocked()).toBeTrue();
    fixture.componentInstance.creating.set(false);
    fixture.componentInstance.busy.set(true);
    expect(guard.blocked()).toBeTrue();
    fixture.destroy();
    expect(guard.blocked()).toBeFalse();
  });

  it('preserves entered details when importing a spreadsheet', async () => {
    const fixture = TestBed.createComponent(CatalogsPage);
    const page = fixture.componentInstance;
    page.create();
    page.name.set('Meu nome');
    page.gyms.set('Minha academia');
    const file = new File([await catalogTemplate()], 'outro.xlsx');
    const input = document.createElement('input');
    input.type = 'file';
    const files = new DataTransfer();
    files.items.add(file);
    input.files = files.files;
    const event = new Event('change');
    Object.defineProperty(event, 'target', { value: input });
    await page.upload(event);
    expect(page.error()).toBe('');
    expect(page.imported().length).toBeGreaterThan(0);
    expect(page.name()).toBe('Meu nome');
    expect(page.gyms()).toBe('Minha academia');
  });

  it('opens the share link and reports when synchronization cannot prepare it', async () => {
    const fixture = TestBed.createComponent(CatalogsPage);
    const page = fixture.componentInstance;
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    await page.share(other);
    expect(navigate).toHaveBeenCalledWith(['/shared', 'share-id']);
    await page.share(catalog);
    expect(page.error()).toContain('sincronizando');
  });

  it('personalizes the starter catalog when its priority is changed', async () => {
    const store = TestBed.inject(WorkoutStore);
    const starter = { ...catalog, id: essencialCatalogId };
    store.catalogs.set([starter, other]);
    const ensure = spyOn(TestBed.inject(PersonalEssentialService), 'ensure').and.resolveTo({
      catalog: { ...starter, id: 'personal', order: -1 }, userId: 1
    });
    const save = spyOn(store, 'saveCatalog').and.resolveTo();
    const page = TestBed.createComponent(CatalogsPage).componentInstance;
    await page.move(starter, 1);
    expect(ensure).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
