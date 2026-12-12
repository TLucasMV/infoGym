import { afterNextRender, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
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
import { UpdateGuard } from './core/update-guard.service';

const updateNoticeKey = 'bora-frango-updated';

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
  readonly firstName = computed(() => this.sync.userName()?.trim().split(/\s+/)[0] ?? '');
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
  private readonly updateGuard = inject(UpdateGuard);
  private readonly router = inject(Router);
  readonly updateReady = signal(false);
  readonly updateCompleted = signal(false);
  readonly updateError = signal('');
  readonly navigating = signal(false);
  readonly navigationError = signal('');
  readonly startupError = signal('');
  private navigationId = 0;
  private failedUrl = '';
  private readonly rendered = signal(false);
  private readonly visible = signal(document.visibilityState === 'visible');
  private checking = false;
  private reloading = false;

  constructor() {
    inject(ThemeService);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => this.rendered.set(true));
    if (this.updates.isEnabled) {
      try {
        if (sessionStorage.getItem(updateNoticeKey)) {
          sessionStorage.removeItem(updateNoticeKey);
          this.updateCompleted.set(true);
          const timer = setTimeout(() => this.updateCompleted.set(false), 5000);
          destroyRef.onDestroy(() => clearTimeout(timer));
        }
      } catch (error) {
        console.error('Não foi possível verificar a confirmação da atualização.', error);
        this.updateError.set('Não foi possível confirmar a atualização neste aparelho.');
      }
      this.updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe((event) => {
        if (event.type === 'VERSION_READY') {
          this.updateReady.set(true);
        } else if (event.type === 'VERSION_INSTALLATION_FAILED') {
          console.error('Não foi possível baixar a atualização.', event.error);
          this.updateError.set('Não foi possível baixar a atualização. Tente novamente.');
        }
      });
      const onVisibilityChange = () => {
        this.visible.set(document.visibilityState === 'visible');
        if (this.visible()) void this.checkForUpdate();
      };
      const onOnline = () => void this.checkForUpdate();
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('online', onOnline);
      destroyRef.onDestroy(() => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('online', onOnline);
      });
      void this.checkForUpdate();
      effect(() => {
        if (this.updateReady() && this.rendered() && this.visible() && this.store.ready() &&
            !this.store.activeWorkout() && !this.navigating() && !this.updateGuard.blocked()) {
          this.applyUpdate();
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

  async checkForUpdate(): Promise<void> {
    if (!this.updates.isEnabled || this.checking) return;
    this.checking = true;
    try {
      await this.updates.checkForUpdate();
      this.updateError.set('');
    } catch (error) {
      console.error('Não foi possível verificar atualizações.', error);
      this.updateError.set('Não foi possível verificar atualizações. Confira sua conexão e tente novamente.');
    } finally {
      this.checking = false;
    }
  }

  retryUpdate(): void {
    this.updateError.set('');
    if (this.updateReady() && this.rendered() && this.visible() && this.store.ready() &&
        !this.store.activeWorkout() && !this.navigating() && !this.updateGuard.blocked()) {
      this.applyUpdate();
    } else {
      void this.checkForUpdate();
    }
  }

  private applyUpdate(): void {
    if (this.reloading) return;
    try {
      sessionStorage.setItem(updateNoticeKey, '1');
    } catch (error) {
      console.error('Não foi possível preparar a confirmação da atualização.', error);
      this.updateError.set('Não foi possível preparar a atualização neste aparelho.');
      return;
    }
    this.reloading = true;
    this.reload();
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
