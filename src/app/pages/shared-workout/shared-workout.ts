import { CommonModule } from '@angular/common';
import { Component, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SyncService } from '../../core/sync.service';
import { UpdateGuard } from '../../core/update-guard.service';
import { WorkoutShareService, SharedWorkout } from '../../core/workout-share.service';
import { WorkoutStore } from '../../core/workout-store.service';
import { LoadingIndicator } from '../../shared/loading-indicator';

@Component({
  selector: 'app-shared-workout',
  imports: [CommonModule, RouterLink, LoadingIndicator],
  templateUrl: './shared-workout.html',
  styleUrl: '../shared-catalog/shared-catalog.scss'
})
export class SharedWorkoutPage {
  readonly sync = inject(SyncService);
  readonly store = inject(WorkoutStore);
  private readonly shares = inject(WorkoutShareService);
  private readonly router = inject(Router);
  readonly shareId = inject(ActivatedRoute).snapshot.paramMap.get('shareId') ?? '';
  readonly share = signal<SharedWorkout | null>(null);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly revoked = signal(false);
  readonly copied = signal(false);
  readonly shareLink = `${location.origin}/shared-workout/${encodeURIComponent(this.shareId)}`;
  private loadVersion = 0;

  constructor() {
    inject(UpdateGuard).register(() => this.busy());
    effect(() => {
      const signedIn = !!this.sync.userName();
      const online = this.sync.online();
      const initializing = this.sync.initializing();
      untracked(() => {
        if (signedIn && online && !initializing && !this.revoked()) void this.load();
        else {
          this.loadVersion++;
          this.loading.set(false);
          this.share.set(null);
        }
      });
    });
  }

  async load(): Promise<void> {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.error.set('');
    try {
      const share = await this.shares.get(this.shareId);
      if (version === this.loadVersion) this.share.set(share);
    } catch (error) {
      if (version === this.loadVersion) {
        console.error('Não foi possível carregar o treino compartilhado.', error);
        this.error.set(error instanceof Error ? error.message : 'Não foi possível carregar o treino.');
      }
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }

  async start(): Promise<void> {
    const share = this.share();
    if (!share || this.busy() || !this.store.ready()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.shares.startCopy(share.content);
      if (!await this.router.navigateByUrl('/workout')) {
        throw new Error('O treino foi salvo, mas não foi possível abri-lo. Acesse Treino para continuar.');
      }
    } catch (error) {
      console.error('Não foi possível iniciar o treino compartilhado.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível iniciar o treino.');
    } finally {
      this.busy.set(false);
    }
  }

  async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.shareLink);
      this.copied.set(true);
      this.error.set('');
    } catch (error) {
      console.error('Não foi possível copiar o link.', error);
      this.error.set('Não foi possível copiar o link. Selecione e copie o endereço abaixo.');
    }
  }

  async revoke(dialog: HTMLDialogElement): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.shares.revoke(this.shareId);
      this.loadVersion++;
      this.share.set(null);
      this.revoked.set(true);
      dialog.close();
    } catch (error) {
      console.error('Não foi possível desativar o link.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível desativar o link.');
      dialog.close();
    } finally {
      this.busy.set(false);
    }
  }
}
