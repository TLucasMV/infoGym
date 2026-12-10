import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CatalogShareService } from '../../core/catalog-share.service';
import { SyncService } from '../../core/sync.service';
import { SocialPage } from './social';

describe('social loading', () => {
  it('shows progress for a pending search and avoids empty results after failure', async () => {
    let reject!: (error: Error) => void;
    const pending = new Promise<Response>((_, fail) => { reject = fail; });
    spyOn(window, 'fetch').and.returnValue(pending);
    spyOn(console, 'error');
    const sync = { userName: signal<string | null>('Teste'), userId: signal<number | null>(1),
      online: signal(true), initializing: signal(false), state: signal('synced') };
    await TestBed.configureTestingModule({
      imports: [SocialPage],
      providers: [provideRouter([]), { provide: SyncService, useValue: sync },
        { provide: CatalogShareService, useValue: { discover: () => Promise.resolve([]) } }]
    }).compileComponents();
    const fixture = TestBed.createComponent(SocialPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Buscando pessoas e atividades');
    expect(fixture.nativeElement.textContent).not.toContain('Nenhuma pessoa encontrada');
    reject(new Error('offline'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Não foi possível carregar o social');
    expect(fixture.nativeElement.textContent).not.toContain('Nenhuma pessoa encontrada');
    expect(fixture.nativeElement.textContent).toContain('Tentar novamente');
  });
});
