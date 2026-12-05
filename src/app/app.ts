import { Component, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { SyncService } from './core/sync.service';
import { WorkoutStore } from './core/workout-store.service';
import { InstallGuideService } from './core/install-guide.service';

@Component({
  selector: 'app-root',
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);
  readonly installGuide = inject(InstallGuideService);
  private readonly updates = inject(SwUpdate);
  readonly updateReady = signal(false);

  constructor() {
    if (this.updates.isEnabled) {
      this.updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe((event) => {
        if (event.type === 'VERSION_READY') {
          this.updateReady.set(true);
        }
      });
    }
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

  private async initialize(): Promise<void> {
    await this.store.initialize();
    await this.sync.initialize();
  }
}
