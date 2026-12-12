import { Injectable, signal } from '@angular/core';

export const themePalettes = [
  { id: 'flame', name: 'Frango Flame', color: '#ad3518' },
  { id: 'iron', name: 'Iron Blue', color: '#2456aa' },
  { id: 'violet', name: 'Electric Violet', color: '#6940ac' },
  { id: 'crimson', name: 'Steel & Crimson', color: '#a12e45' },
  { id: 'nuclear', name: 'Nuclear Lime', color: '#caff38' },
  { id: 'toxic', name: 'Toxic Green', color: '#40f79a' }
] as const;

export type ThemePalette = typeof themePalettes[number]['id'];
export type ThemeMode = 'dark' | 'light';

const storageKey = 'bora-frango-appearance';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly palettes = themePalettes;
  readonly mode = signal<ThemeMode>('dark');
  readonly palette = signal<ThemePalette>('flame');
  readonly storageError = signal('');

  constructor() {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const value: unknown = JSON.parse(saved);
        if (!this.isPreferences(value)) throw new Error('Preferências de aparência inválidas.');
        this.mode.set(value.mode);
        this.palette.set(value.palette);
      }
    } catch (error) {
      console.error('Não foi possível carregar a aparência.', error);
      this.storageError.set('Não foi possível carregar a aparência salva neste aparelho.');
    }
    this.apply();
  }

  setMode(mode: ThemeMode): void {
    this.mode.set(mode);
    this.save();
  }

  setPalette(palette: ThemePalette): void {
    this.palette.set(palette);
    this.save();
  }

  private save(): void {
    this.apply();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ mode: this.mode(), palette: this.palette() }));
      this.storageError.set('');
    } catch (error) {
      console.error('Não foi possível salvar a aparência.', error);
      this.storageError.set('Não foi possível salvar a aparência neste aparelho.');
    }
  }

  private apply(): void {
    const root = document.documentElement;
    root.dataset['themeMode'] = this.mode();
    root.dataset['themePalette'] = this.palette();
    const background = getComputedStyle(root).getPropertyValue('--background').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
  }

  private isPreferences(value: unknown): value is { mode: ThemeMode; palette: ThemePalette } {
    if (typeof value !== 'object' || value === null || !('mode' in value) || !('palette' in value)) return false;
    return (value.mode === 'dark' || value.mode === 'light') &&
      themePalettes.some(palette => palette.id === value.palette);
  }
}
