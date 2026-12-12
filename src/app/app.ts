import { Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { SyncService } from './core/sync.service';
import { WorkoutStore } from './core/workout-store.service';
import { InstallGuideService } from './core/install-guide.service';
import { LoadingIndicator } from './shared/loading-indicator';
import { weeklyStreak } from './core/weekly-streak';
import { ThemeService } from './core/theme.service';

@Component({
  selector: 'app-root',
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, LoadingIndicator],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);
  readonly installGuide = inject(InstallGuideService);
  readonly streak = computed(() => weeklyStreak(this.store.completedWorkouts()));
  readonly syncIndicator = computed(() => {
    if (!this.sync.online()) return { status: 'disconnected', label: 'Offline. Os dados ficam neste aparelho.' };
    if (this.sync.initializing()) return { status: 'pending', label: 'Conectando à conta.' };
    if (this.sync.state() === 'error') return { status: 'disconnected', label: 'Erro de sincronização. Abra a conta para detalhes.' };
    if (!this.sync.configured || !this.sync.userName()) {
      return { status: 'disconnected', label: 'Sincronização indisponível. Os dados ficam neste aparelho.' };
    }
    if (this.sync.state() !== 'synced' || this.sync.queuedCount()) {
      return { status: 'pending', label: 'Sincronização em andamento ou pendente.' };
    }
    return { status: 'synced', label: 'Sincronizado.' };
  });
  private readonly updates = inject(SwUpdate);
  private readonly router = inject(Router);
  readonly updateReady = signal(false);
  readonly navigating = signal(false);
  readonly navigationError = signal('');
  readonly startupError = signal('');
  private navigationId = 0;
  private failedUrl = '';

  constructor() {
    inject(ThemeService);
    if (this.updates.isEnabled) {
      this.updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe((event) => {
        if (event.type === 'VERSION_READY') {
          this.updateReady.set(true);
        }
      });
    }
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart) {
        this.navigationId = event.id;
        this.navigating.set(true);
        this.navigationError.set('');
      } else if ((event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError) &&
          event.id === this.navigationId) {
        this.navigating.set(false);
        if (event instanceof NavigationError) {
          console.error('Não foi possível abrir a página.', event.error);
          this.failedUrl = event.url;
          this.navigationError.set('Não foi possível abrir esta página. Verifique sua conexão e tente novamente.');
        }
      }
    });
    void this.initialize();
    effect(() => {
      this.store.revision();
      if (this.store.ready()) {
        void this.sync.syncNow();
      }
    });
  }

  reload(): void {
    document.location.reload();
  }

  retryNavigation(): void {
    void this.router.navigateByUrl(this.failedUrl);
  }

  async initialize(): Promise<void> {
    this.startupError.set('');
    try {
      await this.store.initialize();
      await this.sync.initialize();
    } catch (error) {
      console.error('Não foi possível iniciar o aplicativo.', error);
      this.startupError.set('Não foi possível carregar os dados deste aparelho. Tente novamente.');
    }
  }
}
