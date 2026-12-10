import { Component, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SyncService } from '../../core/sync.service';
import { CatalogShareService, SharedCatalogSummary } from '../../core/catalog-share.service';
import { LoadingIndicator } from '../../shared/loading-indicator';

interface Profile {
  id: number;
  name: string;
  isPrivate: boolean;
  relationship: 'self' | 'following' | 'pending' | null;
}

interface FeedPost {
  id: string;
  authorId: number;
  authorName: string;
  endedAt: string;
  kind: 'workout' | 'streak' | 'catalog';
  groups: string[];
  exercises: { name: string; sets: number | null; maxWeight: number | null }[];
  catalogId: string | null;
  catalogName: string | null;
  weeks: number | null;
}

@Component({
  selector: 'app-social',
  imports: [DatePipe, FormsModule, RouterLink, LoadingIndicator],
  templateUrl: './social.html',
  styleUrl: './social.scss'
})
export class SocialPage {
  readonly sync = inject(SyncService);
  private readonly shares = inject(CatalogShareService);
  readonly profileId = Number(inject(ActivatedRoute).snapshot.paramMap.get('profileId')) || null;
  readonly profile = signal<Profile | null>(null);
  readonly ownProfile = signal<Profile | null>(null);
  readonly people = signal<Profile[]>([]);
  readonly requests = signal<{ id: number; name: string }[]>([]);
  readonly feed = signal<FeedPost[]>([]);
  readonly catalogs = signal<SharedCatalogSummary[]>([]);
  readonly query = signal('');
  readonly error = signal('');
  readonly loading = signal(false);
  readonly busy = signal(false);
  private loadVersion = 0;

  constructor() {
    effect(() => {
      this.sync.userName();
      this.sync.userId();
      const initializing = this.sync.initializing();
      const online = this.sync.online();
      untracked(() => {
        if (!initializing && online) void this.load();
        else {
          this.loadVersion++;
          this.loading.set(false);
        }
      });
    });
  }

  async load(): Promise<void> {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.error.set('');
    try {
      const currentId = this.sync.userId();
      if (this.profileId) {
        const profile = await this.get<Profile>(`/api/social/profiles/${this.profileId}`);
        if (version === this.loadVersion) this.profile.set(profile);
      } else if (currentId) {
        const [own, people, requests, feed, catalogs] = await Promise.all([
          this.get<Profile>(`/api/social/profiles/${currentId}`),
          this.get<Profile[]>(`/api/social/people?q=${encodeURIComponent(this.query().trim())}`),
          this.get<{ id: number; name: string }[]>('/api/social/requests'),
          this.get<FeedPost[]>('/api/social/feed'),
          this.shares.discover()
        ]);
        if (version === this.loadVersion) {
          this.ownProfile.set(own);
          this.people.set(people);
          this.requests.set(requests);
          this.feed.set(feed);
          this.catalogs.set(catalogs);
        }
      }
    } catch (error) {
      if (version === this.loadVersion) {
        console.error('Não foi possível carregar o social.', error);
        this.error.set('Não foi possível carregar o social. Verifique sua conexão e tente novamente.');
      }
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }

  async follow(profile: Profile): Promise<void> {
    const following = profile.relationship === 'following' || profile.relationship === 'pending';
    await this.change(`/api/social/follows/${profile.id}`, following ? 'DELETE' : 'POST');
  }

  async privacy(isPrivate: boolean): Promise<void> {
    await this.change('/api/social/privacy', 'PUT', { isPrivate });
  }

  async request(id: number, approve: boolean): Promise<void> {
    await this.change(`/api/social/requests/${id}${approve ? '/approve' : ''}`, approve ? 'POST' : 'DELETE');
  }

  private async change(path: string, method: string, body?: object): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const response = await fetch(path, {
        method,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      });
      if (!response.ok) throw new Error(`Social request failed (${response.status}).`);
      await this.load();
    } catch (error) {
      console.error('Não foi possível atualizar o social.', error);
      this.error.set('Não foi possível salvar. Verifique sua conexão e tente novamente.');
    } finally {
      this.busy.set(false);
    }
  }

  private async get<T>(path: string): Promise<T> {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Social request failed (${response.status}).`);
    return response.json() as Promise<T>;
  }
}
