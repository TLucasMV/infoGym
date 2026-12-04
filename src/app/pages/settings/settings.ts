import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SyncService } from '../../core/sync.service';
import { WorkoutStore } from '../../core/workout-store.service';

@Component({
  selector: 'app-settings',
  imports: [CommonModule],
  templateUrl: './settings.html',
  styleUrl: './settings.scss'
})
export class SettingsPage {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);
  readonly busy = signal(false);
  readonly actionMessage = signal('');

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
    await this.sync.syncNow();
    this.busy.set(false);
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
