import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SyncService } from '../../core/sync.service';
import { SettingsPage } from './settings';

describe('Settings installation guide', () => {
  it('opens the requested platform instructions when navigating within settings', async () => {
    const fragment = new BehaviorSubject<string | null>(null);
    TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [{ provide: ActivatedRoute, useValue: { fragment, snapshot: { fragment: null } } }]
    });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    await fixture.whenStable();

    fragment.next('install-ios');
    const ios = fixture.nativeElement.querySelector('#install-ios') as HTMLDetailsElement;
    const android = fixture.nativeElement.querySelector('#install-android') as HTMLDetailsElement;
    expect(ios.open).toBeTrue();
    expect(android.open).toBeFalse();

    fragment.next('install-android');
    expect(android.open).toBeTrue();
  });
});

describe('Settings synchronization status', () => {
  beforeEach(() => {
    const fragment = new BehaviorSubject<string | null>(null);
    TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [{ provide: ActivatedRoute, useValue: { fragment, snapshot: { fragment: null } } }]
    });
  });

  afterEach(() => {
    delete document.documentElement.dataset['themeMode'];
    delete document.documentElement.dataset['themePalette'];
  });

  it('lets the user select light mode and each of the six palettes', () => {
    spyOn(Storage.prototype, 'getItem').and.returnValue(null);
    spyOn(Storage.prototype, 'setItem');
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const modes = page.querySelectorAll<HTMLButtonElement>('.mode-options button');
    const palettes = page.querySelectorAll<HTMLButtonElement>('.palette-option');
    expect(palettes.length).toBe(6);
    modes[1].click();
    fixture.detectChanges();
    expect(modes[1].getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.dataset['themeMode']).toBe('light');
    for (const [index, id] of ['flame', 'iron', 'violet', 'crimson', 'nuclear', 'toxic'].entries()) {
      palettes[index].click();
      fixture.detectChanges();
      expect(palettes[index].getAttribute('aria-pressed')).toBe('true');
      expect(document.documentElement.dataset['themePalette']).toBe(id);
    }
  });

  it('keeps selected controls and primary buttons readable in every appearance', () => {
    spyOn(Storage.prototype, 'getItem').and.returnValue(null);
    spyOn(Storage.prototype, 'setItem');
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const button = document.createElement('button');
    button.className = 'primary';
    page.appendChild(button);
    const context = document.createElement('canvas').getContext('2d')!;
    const luminance = (color: string): number => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const rgb = context.getImageData(0, 0, 1, 1).data;
      return [0, 1, 2].reduce((sum, index) => {
        const value = rgb[index] / 255;
        const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        return sum + linear * [0.2126, 0.7152, 0.0722][index];
      }, 0);
    };
    const contrast = (element: Element): number => {
      const style = getComputedStyle(element);
      const foreground = luminance(style.color);
      const background = luminance(style.backgroundColor);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    };
    for (const mode of ['dark', 'light'] as const) {
      fixture.componentInstance.theme.setMode(mode);
      for (const palette of fixture.componentInstance.theme.palettes) {
        fixture.componentInstance.theme.setPalette(palette.id);
        fixture.detectChanges();
        const selected = page.querySelector('.palette-option.selected')!;
        expect(contrast(button)).withContext(`${mode} ${palette.id} primary`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(selected)).withContext(`${mode} ${palette.id} selected`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reports when the appearance cannot be saved', () => {
    spyOn(Storage.prototype, 'getItem').and.returnValue(null);
    spyOn(Storage.prototype, 'setItem').and.throwError('Storage unavailable');
    spyOn(console, 'error');
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    page.querySelectorAll<HTMLButtonElement>('.mode-options button')[1].click();
    fixture.detectChanges();
    expect(page.querySelector('.appearance [role="alert"]')?.textContent).toContain('Não foi possível salvar');
  });

  it('shows only pending items and explains automatic synchronization', () => {
    const sync = TestBed.inject(SyncService);
    sync.initializing.set(false);
    sync.userName.set('Ana');
    sync.online.set(false);
    sync.queuedCount.set(1);
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('.pending-status')?.textContent).toContain('1 item pendente');
    expect(page.querySelector('.pending-status')?.textContent).toContain('Será sincronizado automaticamente quando houver internet');
    expect(page.textContent).not.toContain('Sincronizar agora');
    expect(page.textContent).not.toContain('NESTE APARELHO');
    expect(page.textContent).not.toContain('Armazenamento e sincronização');
    expect(page.textContent).not.toContain('Cada treino é salvo');

    sync.queuedCount.set(2);
    fixture.detectChanges();
    expect(page.querySelector('.pending-status')?.textContent).toContain('2 itens pendentes');
    expect(page.querySelector('.pending-status')?.textContent).toContain('Serão sincronizados');
    sync.online.set(true);
    sync.queuedCount.set(0);
    fixture.detectChanges();
    expect(page.querySelector('.pending-status')?.textContent).toContain('Nenhum item pendente');
  });

  it('keeps errors and conflict recovery visible without a manual sync button', () => {
    const sync = TestBed.inject(SyncService);
    sync.initializing.set(false);
    sync.online.set(true);
    sync.userName.set('Ana');
    sync.state.set('error');
    sync.error.set('Conflito de exercício');
    sync.exerciseConflictId.set('exercise');
    sync.queuedCount.set(1);
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Conflito de exercício');
    expect(page.textContent).toContain('Revisar exercício pendente');
    expect(page.textContent).not.toContain('Sincronizar agora');
  });
});
