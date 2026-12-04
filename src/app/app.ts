import { Component, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SyncService } from './core/sync.service';
import { WorkoutStore } from './core/workout-store.service';

@Component({
  selector: 'app-root',
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);

  constructor() {
    void this.initialize();
    effect(() => {
      this.store.revision();
      if (this.store.ready()) {
        void this.sync.syncNow();
      }
    });
  }

  private async initialize(): Promise<void> {
    await this.store.initialize();
    await this.sync.initialize();
  }
}
