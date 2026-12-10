import { afterNextRender, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { SyncService } from '../../core/sync.service';
import { WorkoutStore } from '../../core/workout-store.service';
import { LoadingIndicator } from '../../shared/loading-indicator';

@Component({
  selector: 'app-settings',
  imports: [CommonModule, LoadingIndicator],
  templateUrl: './settings.html',
  styleUrl: './settings.scss'
})
export class SettingsPage {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);
  readonly busy = signal(false);
  readonly actionMessage = signal('');

  constructor() {
    const route = inject(ActivatedRoute);
    let rendered = false;
    route.fragment.pipe(takeUntilDestroyed()).subscribe((fragment) => {
      if (rendered) {
        this.focusInstallGuide(fragment);
      }
    });
    afterNextRender(() => {
      rendered = true;
      this.focusInstallGuide(route.snapshot.fragment);
    });
  }

  private focusInstallGuide(fragment: string | null): void {
    if (fragment !== 'install-guide' && fragment !== 'install-ios' && fragment !== 'install-android') {
      return;
    }
    if (fragment !== 'install-guide') {
      const instructions = document.getElementById(fragment);
      if (instructions instanceof HTMLDetailsElement) {
        instructions.open = true;
      }
    }
    const guide = document.getElementById('install-guide');
    guide?.scrollIntoView();
    guide?.focus({ preventScroll: true });
  }

  async signIn(): Promise<void> {
    this.busy.set(true);
    this.actionMessage.set('');
    try {
      await this.sync.signInWithGoogle();
      this.actionMessage.set('Conta do Google conectada.');
    } catch (error) {
      this.actionMessage.set(error instanceof Error ? error.message : 'Não foi possível entrar.');
    } finally {
      this.busy.set(false);
    }
  }

  async syncNow(): Promise<void> {
    this.busy.set(true);
    this.actionMessage.set('');
    try {
      if (!this.sync.configured) await this.sync.initialize();
      else await this.sync.syncNow();
    } catch (error) {
      console.error('Não foi possível sincronizar.', error);
      this.actionMessage.set('Não foi possível sincronizar. Tente novamente.');
    } finally {
      this.busy.set(false);
    }
  }

  async signOut(): Promise<void> {
    this.busy.set(true);
    this.actionMessage.set('');
    try {
      await this.sync.signOut();
    } catch (error) {
      console.error('Não foi possível sair da conta.', error);
      this.actionMessage.set('Não foi possível sair da conta. Verifique sua conexão e tente novamente.');
    } finally {
      this.busy.set(false);
    }
  }

  async reviewExerciseConflict(): Promise<void> {
    this.busy.set(true);
    this.actionMessage.set('');
    try {
      await this.sync.reviewExerciseConflict();
    } catch (error) {
      this.actionMessage.set(error instanceof Error ? error.message : 'Não foi possível revisar o exercício.');
    } finally {
      this.busy.set(false);
    }
  }

  async keepBothExerciseVersions(): Promise<void> {
    this.busy.set(true);
    this.actionMessage.set('');
    try {
      await this.sync.keepBothExerciseVersions();
      this.actionMessage.set('As duas versões foram preservadas. A sincronização continuará em seguida.');
      await this.sync.syncNow();
      if (this.sync.state() === 'synced') {
        this.actionMessage.set('As duas versões foram preservadas e a sincronização foi concluída.');
      }
    } catch (error) {
      this.actionMessage.set(error instanceof Error ? error.message : 'Não foi possível preservar as versões.');
    } finally {
      this.busy.set(false);
    }
  }

  async reviewCatalogConflict(): Promise<void> {
    this.busy.set(true);
    this.actionMessage.set('');
    try {
      await this.sync.reviewCatalogConflict();
    } catch (error) {
      this.actionMessage.set(error instanceof Error ? error.message : 'Não foi possível revisar o catálogo.');
    } finally {
      this.busy.set(false);
    }
  }

  async keepBothCatalogVersions(): Promise<void> {
    this.busy.set(true);
    this.actionMessage.set('');
    try {
      await this.sync.keepBothCatalogVersions();
      this.actionMessage.set('Os dois catálogos foram preservados. A sincronização continuará em seguida.');
      await this.sync.syncNow();
      if (this.sync.state() === 'synced') {
        this.actionMessage.set('Os dois catálogos foram preservados e a sincronização foi concluída.');
      }
    } catch (error) {
      this.actionMessage.set(error instanceof Error ? error.message : 'Não foi possível preservar os catálogos.');
    } finally {
      this.busy.set(false);
    }
  }

  syncStateLabel(): string {
    return {
      disabled: 'Aguardando configuração',
      offline: 'Offline',
      local: 'Salvo localmente',
      syncing: 'Sincronizando',
      synced: 'Sincronizado',
      error: 'Erro'
    }[this.sync.state()];
  }
}
