import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CatalogShareService, SharedCatalog } from '../../core/catalog-share.service';
import { SyncService } from '../../core/sync.service';
import { SharedCatalogPage } from './shared-catalog';

describe('shared catalog loading', () => {
  it('shows loading and offline states and ignores a response after going offline', async () => {
    let finish!: (value: SharedCatalog) => void;
    const sync = { userName: signal<string | null>('Teste'), online: signal(true), initializing: signal(false), state: signal('synced') };
    const shares = { getShare: jasmine.createSpy().and.callFake(() =>
      new Promise<SharedCatalog>(resolve => { finish = resolve; })) };
    await TestBed.configureTestingModule({
      imports: [SharedCatalogPage],
      providers: [provideRouter([]), { provide: SyncService, useValue: sync },
        { provide: CatalogShareService, useValue: shares }]
    }).compileComponents();
    const fixture = TestBed.createComponent(SharedCatalogPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Carregando catálogo compartilhado');
    sync.online.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Catálogo indisponível offline');
    finish({ id: 'one', active: true, ownerId: 1, ownerName: 'Teste',
      content: { catalog: { id: 'a', name: 'Antigo', gymNames: [], exerciseIds: [] }, exercises: [], groups: [] } });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.share()).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Antigo');
  });
});
