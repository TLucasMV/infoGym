import { Component, effect, input, OnDestroy, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LoadingIndicator } from './loading-indicator';
import { exerciseSearchTerm } from './exercise-search-terms';
import { broaderExerciseSearch, GifResult, rankExerciseResults } from './exercise-result-ranking';

@Component({
  selector: 'app-exercise-gif-picker',
  imports: [FormsModule, LoadingIndicator],
  template: `
    <div class="gif-picker">
      <strong>Buscar animação do exercício</strong>
      <label>Fonte
        <select [ngModel]="provider()" (ngModelChange)="changeProvider($event)">
          <option value="open">Biblioteca gratuita</option>
          <option value="exercisedb">ExerciseDB</option>
        </select>
      </label>
      @if (provider() === 'open') {
        <p>As figuras são simplificadas. Confira se o movimento e o equipamento estão corretos.</p>
      } @else {
        <p>O termo de busca será enviado ao ExerciseDB. Confira o movimento e o equipamento.</p>
      }
      @if (suggested()) { <p>Sugestão em inglês baseada no nome do exercício. Você pode alterar a busca.</p> }
      <form class="gif-search" (ngSubmit)="search()">
        <input aria-label="Buscar animação" [ngModel]="query()" (ngModelChange)="query.set($event)" name="gifQuery" maxlength="150" />
        <button class="secondary" type="submit" [disabled]="loading() || selecting() || !query().trim()">Buscar animação</button>
      </form>
      @if (loading()) { <app-loading-indicator message="Buscando GIFs..." /> }
      @if (selecting()) { <app-loading-indicator message="Preparando GIF para salvar offline..." /> }
      @if (error()) { <p class="gif-error" role="alert">{{ error() }}</p> }
      @if (searched() && !loading() && !error() && !results().length) {
        <p>Nenhum resultado. Tente pesquisar em inglês.</p>
      }
      @if (broaderQuery()) { <p>Também buscamos por “{{ broaderQuery() }}”. Confira o movimento e o equipamento.</p> }
      @if (results().length) {
        <div class="gif-results" aria-label="GIFs encontrados">
          @for (result of results(); track result.id) {
            <button type="button" class="gif-option" [disabled]="selecting()" (click)="select(result)"
              [attr.aria-label]="'Escolher GIF: ' + result.name">
              <img [src]="imageUrl(result.id)" [alt]="result.name" loading="lazy" (error)="previewFailed()" />
              <span>{{ result.name }}</span>
            </button>
          }
        </div>
      }
      @if (provider() === 'open') {
        <small>Figuras: <a href="https://github.com/AbanoubAmir/open-exercise-figures" target="_blank" rel="noopener noreferrer">Open Exercise Figures</a> (CC0).</small>
      } @else {
        <small>GIFs por <a href="https://ascendapi.com" target="_blank" rel="noopener noreferrer">AscendAPI / ExerciseDB</a>.</small>
      }
    </div>
  `,
  styles: [`
    .gif-picker { display: grid; gap: .6rem; }
    .gif-picker p { margin: 0; color: var(--muted); font-size: .75rem; }
    .gif-picker .gif-error { color: var(--danger); }
    .gif-search { display: flex; flex-wrap: wrap; gap: .5rem; }
    .gif-search input { flex: 1 1 10rem; min-width: 0; }
    .gif-results { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; }
    .gif-option { display: grid; gap: .35rem; padding: .5rem; text-align: left; color: var(--text);
      background: var(--surface); border: 1px solid var(--border); border-radius: .6rem; overflow-wrap: anywhere; }
    .gif-option img { width: 100%; height: 110px; object-fit: contain; }
    .gif-option span, small { font-size: .7rem; }
  `]
})
export class ExerciseGifPicker implements OnDestroy {
  readonly exerciseName = input('');
  readonly selected = output<string>();
  readonly workingChange = output<boolean>();
  readonly query = signal('');
  readonly suggested = signal(false);
  readonly broaderQuery = signal('');
  readonly results = signal<GifResult[]>([]);
  readonly loading = signal(false);
  readonly selecting = signal(false);
  readonly searched = signal(false);
  readonly error = signal('');
  readonly provider = signal<'open' | 'exercisedb'>('open');
  private searchAbort?: AbortController;
  private selectionAbort?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private version = 0;

  constructor() {
    effect(() => {
      const name = this.exerciseName().trim();
      untracked(() => {
        const search = exerciseSearchTerm(name);
        this.query.set(search.query);
        this.suggested.set(search.translated);
        this.cancel();
        this.results.set([]);
        this.searched.set(false);
        this.error.set('');
        this.broaderQuery.set('');
        if (name.length >= 3) this.timer = setTimeout(() => void this.search(), 1200);
      });
    });
  }

  ngOnDestroy(): void {
    this.cancel();
  }

  changeProvider(provider: 'open' | 'exercisedb'): void {
    this.cancel();
    this.provider.set(provider);
    this.results.set([]);
    this.error.set('');
    this.searched.set(false);
    this.broaderQuery.set('');
    if (this.query().trim()) void this.search();
  }

  async search(): Promise<void> {
    const name = this.query().trim();
    if (!name || name.length > 150) return;
    this.cancel();
    const version = this.version;
    const controller = new AbortController();
    this.searchAbort = controller;
    this.loading.set(true);
    this.error.set('');
    this.results.set([]);
    this.searched.set(false);
    this.broaderQuery.set('');
    try {
      const request = async (term: string): Promise<GifResult[]> => {
        if (this.provider() === 'open') {
          const { openExerciseCatalog } = await import('./open-exercise-catalog');
          return openExerciseCatalog;
        }
        const response = await fetch('/api/exercise-images/search', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: term }), signal: controller.signal
        });
        if (response.status === 429) throw new Error('Muitas buscas. Aguarde um pouco antes de tentar novamente.');
        if (!response.ok) throw new Error('Não foi possível buscar GIFs. Confira a conexão e tente novamente.');
        const data: unknown = await response.json();
        if (!Array.isArray(data) || data.length > 25 || data.some(item =>
          !item || typeof item.id !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(item.id) || typeof item.name !== 'string')) {
          throw new Error('A resposta da busca é inválida. Tente novamente.');
        }
        return data;
      };
      let matches = rankExerciseResults(name, await request(name));
      const broader = broaderExerciseSearch(name);
      if (!matches.length && broader && version === this.version) {
        const candidates = await request(broader);
        matches = rankExerciseResults(name, candidates);
        if (version === this.version) this.broaderQuery.set(broader);
      }
      if (version === this.version) {
        this.results.set(matches);
        this.searched.set(true);
      }
    } catch (error) {
      if (!controller.signal.aborted && version === this.version) {
        console.error('Não foi possível buscar GIFs.', error);
        this.error.set(error instanceof Error ? error.message : 'Não foi possível buscar GIFs.');
      }
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }

  imageUrl(id: string): string {
    if (this.provider() === 'open') {
      return `https://raw.githubusercontent.com/AbanoubAmir/open-exercise-figures/e70493854afa3a8ceb6d049e975b81f0c9d08f8c/animations/${encodeURIComponent(id)}.webp`;
    }
    return `/api/exercise-images/${encodeURIComponent(id)}`;
  }

  previewFailed(): void {
    this.error.set('Não foi possível carregar uma prévia. Verifique a conexão ou aguarde antes de tentar novamente.');
  }

  async select(result: GifResult): Promise<void> {
    if (this.selecting()) return;
    const version = this.version;
    const controller = new AbortController();
    this.selectionAbort = controller;
    this.selecting.set(true);
    this.workingChange.emit(true);
    this.error.set('');
    try {
      const response = await fetch(this.imageUrl(result.id), { signal: controller.signal });
      if (response.status === 429) throw new Error('Muitos GIFs solicitados. Aguarde um pouco e tente novamente.');
      if (!response.ok) throw new Error('Não foi possível carregar o GIF. Tente novamente.');
      const blob = await response.blob();
      const expectedType = this.provider() === 'open' ? 'image/webp' : 'image/gif';
      if (blob.type !== expectedType || blob.size > 1024 * 1024) {
        throw new Error('A animação é inválida ou ultrapassa 1 MB.');
      }
      const image = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('GIF inválido.'));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      if (version === this.version) this.selected.emit(image);
    } catch (error) {
      if (!controller.signal.aborted && version === this.version) {
        console.error('Não foi possível selecionar o GIF.', error);
        this.error.set(error instanceof Error ? error.message : 'Não foi possível selecionar o GIF.');
      }
    } finally {
      if (version === this.version) {
        this.selecting.set(false);
        this.workingChange.emit(false);
      }
    }
  }

  private cancel(): void {
    clearTimeout(this.timer);
    this.version++;
    this.searchAbort?.abort();
    this.selectionAbort?.abort();
    this.loading.set(false);
    if (this.selecting()) this.workingChange.emit(false);
    this.selecting.set(false);
  }
}
