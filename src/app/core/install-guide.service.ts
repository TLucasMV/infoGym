import { DestroyRef, Injectable, inject, signal } from '@angular/core';

const dismissedKey = 'bora-frango-install-guide-dismissed';

@Injectable({ providedIn: 'root' })
export class InstallGuideService {
  private readonly displayModes = [
    window.matchMedia('(display-mode: standalone)'),
    window.matchMedia('(display-mode: minimal-ui)'),
    window.matchMedia('(display-mode: fullscreen)')
  ];
  readonly installedMode = signal(this.isInstalledMode());
  readonly dismissed = signal(this.readDismissed());

  constructor() {
    const updateMode = () => this.installedMode.set(this.isInstalledMode());
    for (const media of this.displayModes) {
      media.addEventListener('change', updateMode);
    }
    inject(DestroyRef).onDestroy(() => {
      for (const media of this.displayModes) {
        media.removeEventListener('change', updateMode);
      }
    });
  }

  dismiss(): void {
    this.dismissed.set(true);
    try {
      localStorage.setItem(dismissedKey, 'true');
    } catch (error) {
      console.warn('Não foi possível lembrar a preferência do guia de instalação.', error);
    }
  }

  private isInstalledMode(): boolean {
    const iosNavigator = navigator as Navigator & { standalone?: boolean };
    return iosNavigator.standalone === true || this.displayModes.some((media) => media.matches);
  }

  private readDismissed(): boolean {
    try {
      return localStorage.getItem(dismissedKey) === 'true';
    } catch (error) {
      console.warn('Não foi possível ler a preferência do guia de instalação.', error);
      return false;
    }
  }
}
