import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  const key = 'bora-frango-appearance';

  beforeEach(() => {
    spyOn(Storage.prototype, 'getItem').and.returnValue(null);
    spyOn(Storage.prototype, 'setItem');
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    delete document.documentElement.dataset['themeMode'];
    delete document.documentElement.dataset['themePalette'];
  });

  it('applies and restores the selected mode and palette', () => {
    const theme = TestBed.inject(ThemeService);
    expect(theme.mode()).toBe('dark');
    expect(theme.palette()).toBe('flame');
    theme.setMode('light');
    theme.setPalette('nuclear');
    expect(document.documentElement.dataset['themeMode']).toBe('light');
    expect(document.documentElement.dataset['themePalette']).toBe('nuclear');
    expect(localStorage.setItem).toHaveBeenCalledWith(key, JSON.stringify({ mode: 'light', palette: 'nuclear' }));

    TestBed.resetTestingModule();
    (localStorage.getItem as jasmine.Spy).and.returnValue(JSON.stringify({ mode: 'light', palette: 'nuclear' }));
    const restored = TestBed.inject(ThemeService);
    expect(restored.mode()).toBe('light');
    expect(restored.palette()).toBe('nuclear');
    expect(document.documentElement.dataset['themeMode']).toBe('light');
    expect(document.documentElement.dataset['themePalette']).toBe('nuclear');
  });

  it('reports storage failures while still applying the selected appearance', () => {
    spyOn(console, 'error');
    (localStorage.setItem as jasmine.Spy).and.throwError('Storage unavailable');
    const theme = TestBed.inject(ThemeService);
    theme.setPalette('toxic');
    expect(document.documentElement.dataset['themePalette']).toBe('toxic');
    expect(theme.storageError()).toContain('Não foi possível salvar');
  });

  it('reports invalid saved preferences and uses the default appearance', () => {
    spyOn(console, 'error');
    (localStorage.getItem as jasmine.Spy).and.returnValue('{"mode":"light","palette":"unknown"}');
    const theme = TestBed.inject(ThemeService);
    expect(theme.storageError()).toContain('Não foi possível carregar');
    expect(theme.mode()).toBe('dark');
    expect(theme.palette()).toBe('flame');
  });
});
