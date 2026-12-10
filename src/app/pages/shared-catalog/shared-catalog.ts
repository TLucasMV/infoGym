import { Component, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CatalogShareService, SharedCatalog } from '../../core/catalog-share.service';
import { SyncService } from '../../core/sync.service';
import { LoadingIndicator } from '../../shared/loading-indicator';

@Component({
  selector: 'app-shared-catalog',
  imports: [RouterLink, LoadingIndicator],
  templateUrl: './shared-catalog.html',
  styleUrl: './shared-catalog.scss'
})
export class SharedCatalogPage {
  readonly sync = inject(SyncService);
  private readonly shares = inject(CatalogShareService);
  readonly shareId = inject(ActivatedRoute).snapshot.paramMap.get('shareId') ?? '';
  readonly share = signal<SharedCatalog | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly savedCatalog = signal<string | null>(null);
  readonly copiedLink = signal(false);
  readonly shareLink = `${location.origin}/shared/${encodeURIComponent(this.shareId)}`;
  private loadVersion = 0;

  constructor() {
    effect(() => {
      const signedIn = !!this.sync.userName();
      const online = this.sync.online();
      const initializing = this.sync.initializing();
      untracked(() => {
        if (signedIn && online && !initializing) void this.load();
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
      const share = await this.shares.getShare(this.shareId);
      if (version === this.loadVersion) this.share.set(share);
    } catch (error) {
      if (version === this.loadVersion) {
        console.error('Não foi possível carregar o catálogo compartilhado.', error);
        this.error.set('Este catálogo não está disponível. Confira o link e sua conexão.');
      }
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }

  async follow(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.shares.follow(this.shareId);
      this.savedCatalog.set(`followed-${this.shareId}`);
    } catch (error) {
      console.error('Não foi possível acompanhar o catálogo.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível acompanhar o catálogo.');
    } finally {
      this.busy.set(false);
    }
  }

  async copy(): Promise<void> {
    const share = this.share();
    if (!share || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.savedCatalog.set((await this.shares.copy(share)).id);
    } catch (error) {
      console.error('Não foi possível copiar o catálogo.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível copiar o catálogo.');
    } finally {
      this.busy.set(false);
    }
  }

  async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.shareLink);
      this.copiedLink.set(true);
    } catch (error) {
      console.error('Não foi possível copiar o link.', error);
      this.error.set('Não foi possível copiar o link. Selecione e copie o endereço abaixo.');
    }
  }
}
