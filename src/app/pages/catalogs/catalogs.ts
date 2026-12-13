import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ExerciseCatalog } from '../../core/models';
import { essencialCatalogId, WorkoutStore } from '../../core/workout-store.service';
import { PersonalEssentialService } from '../../core/personal-essential.service';
import { catalogTemplate, ImportedExercise, readCatalogWorkbook } from '../../core/catalog-import';
import { SyncService } from '../../core/sync.service';
import { equipmentCategoryLabel } from '../../core/labels';
import { LoadingIndicator } from '../../shared/loading-indicator';
import { ExerciseGifPicker } from '../../shared/exercise-gif-picker';
import { UpdateGuard } from '../../core/update-guard.service';

@Component({
  selector: 'app-catalogs',
  imports: [FormsModule, RouterLink, LoadingIndicator, ExerciseGifPicker],
  templateUrl: './catalogs.html',
  styleUrl: './catalogs.scss'
})
export class CatalogsPage {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);
  private readonly router = inject(Router);
  private readonly personalEssential = inject(PersonalEssentialService);
  readonly editing = signal<ExerciseCatalog | null>(null);
  readonly creating = signal(false);
  readonly name = signal('');
  readonly gyms = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly busyMessage = signal('Salvando catálogo...');
  readonly duplicate = signal<ExerciseCatalog | null>(null);
  readonly imported = signal<{ exercise: ImportedExercise; selected: boolean }[]>([]);
  readonly hasUnclassified = computed(() => this.imported().some(row => row.selected && !row.exercise.muscleGroups.length));
  readonly gifIndex = signal<number | null>(null);
  readonly gifWorking = signal(false);
  readonly equipmentLabel = equipmentCategoryLabel;

  constructor() {
    inject(UpdateGuard).register(() => this.creating() || this.busy() || this.gifWorking());
  }

  create(): void {
    this.editing.set(null);
    this.duplicate.set(null);
    this.name.set('');
    this.gyms.set('');
    this.error.set('');
    this.imported.set([]);
    this.gifIndex.set(null);
    this.creating.set(true);
  }

  edit(catalog: ExerciseCatalog): void {
    this.editing.set(catalog);
    this.duplicate.set(null);
    const userId = this.sync.userId();
    const personal = catalog.id === essencialCatalogId && userId != null
      ? this.store.catalogs().find(item => item.id === `catalog-frango-essencial-user-${userId}`) : undefined;
    this.name.set(personal?.name ?? catalog.name);
    this.gyms.set((personal ?? catalog).gymNames.join('; '));
    this.error.set('');
    this.imported.set([]);
    this.creating.set(true);
  }

  copy(catalog: ExerciseCatalog): void {
    this.editing.set(null);
    this.duplicate.set(catalog);
    this.name.set(`${catalog.name} - cópia`);
    this.gyms.set(catalog.gymNames.join('; '));
    this.error.set('');
    this.imported.set([]);
    this.creating.set(true);
  }

  async save(): Promise<void> {
    if (this.busy() || this.gifWorking()) return;
    if (!this.name().trim()) {
      this.error.set('Informe o nome do catálogo.');
      return;
    }
    this.busyMessage.set('Salvando catálogo...');
    this.busy.set(true);
    this.error.set('');
    const gymNames = this.gyms().split(';').map(name => name.trim()).filter(Boolean);
    try {
      const current = this.editing();
      const duplicate = this.duplicate();
      const imported = this.imported();
      if (current) {
        if (current.id === essencialCatalogId) {
          const { catalog } = await this.personalEssential.ensure();
          await this.store.saveCatalog({
            ...catalog, name: this.name().trim() === current.name ? catalog.name : this.name(), gymNames
          });
        } else {
          await this.store.saveCatalog({ ...current, name: this.name(), gymNames });
        }
      } else if (duplicate) {
        await this.store.duplicateCatalog(duplicate, this.name(), gymNames);
      } else if (imported.length) {
        await this.store.importCatalog(this.name(), gymNames,
          imported.filter(row => row.selected).map(row => row.exercise));
      } else {
        await this.store.createCatalog(this.name(), gymNames);
      }
      this.creating.set(false);
    } catch (error) {
      console.error('Não foi possível salvar o catálogo.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível salvar o catálogo. Tente novamente.');
    } finally {
      this.busy.set(false);
    }
  }

  async downloadTemplate(): Promise<void> {
      if (this.busy()) return;
      this.busyMessage.set('Preparando modelo de planilha...');
      this.busy.set(true);
      try {
        const url = URL.createObjectURL(await catalogTemplate());
        const link = document.createElement('a');
        link.href = url;
        link.download = 'modelo-catalogo-bora-frango.xlsx';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        console.error('Não foi possível gerar o modelo.', error);
        this.error.set('Não foi possível gerar o modelo. Tente novamente.');
      } finally {
        this.busy.set(false);
      }
    }

    async upload(event: Event): Promise<void> {
      const input = event.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file || this.busy()) return;
      this.busyMessage.set('Lendo e verificando a planilha...');
      this.busy.set(true);
      this.error.set('');
      try {
        const rows = await readCatalogWorkbook(file, this.store.selectableTrainingGroups(), this.store.exercises());
        if (!this.name().trim()) this.name.set(file.name.replace(/\.xlsx$/i, ''));
        this.gifIndex.set(null);
        this.imported.set(rows.map(exercise => ({ exercise, selected: true })));
      } catch (error) {
        this.error.set(error instanceof Error ? error.message : 'Não foi possível importar a planilha.');
      } finally {
        input.value = '';
        this.busy.set(false);
      }
    }

  toggleImported(index: number, selected: boolean): void {
    this.imported.update(rows => rows.map((row, i) => i === index ? { ...row, selected } : row));
    if (!selected && this.gifIndex() === index) this.gifIndex.set(null);
  }

  setImportedGif(index: number, image: string | undefined): void {
    this.imported.update(rows => rows.map((row, i) =>
      i === index ? { ...row, exercise: { ...row.exercise, imageDataUrl: image } } : row));
  }

  async move(catalog: ExerciseCatalog, offset: number): Promise<void> {
    const items = this.store.catalogs();
    const index = items.findIndex(item => item.id === catalog.id);
    const other = items[index + offset];
    if (!other || this.busy()) return;
    this.busyMessage.set('Organizando catálogos...');
    this.busy.set(true);
    this.error.set('');
    try {
      if (catalog.id === essencialCatalogId) {
        await this.personalEssential.ensure();
        return;
      }
      // Assign distinct positions even when synchronized catalogs share an order.
      const sorted = [...items];
      [sorted[index], sorted[index + offset]] = [sorted[index + offset], sorted[index]];
      for (let i = 0; i < sorted.length; i++) {
        if (sorted[i].order !== i) await this.store.saveCatalog({ ...sorted[i], order: i });
      }
    } catch (error) {
      console.error('Não foi possível ordenar os catálogos.', error);
      this.error.set('Não foi possível ordenar os catálogos. Tente novamente.');
    } finally {
      this.busy.set(false);
    }
  }

  async share(catalog: ExerciseCatalog): Promise<void> {
    if (this.busy()) return;
    if (!this.sync.userName() || !this.sync.online()) {
      this.error.set('Entre na sua conta e conecte-se à internet para compartilhar.');
      return;
    }
    this.busyMessage.set('Preparando compartilhamento...');
    this.busy.set(true);
    this.error.set('');
    try {
      if (!catalog.publishedShareId) await this.sync.syncNow();
      const current = this.store.catalogs().find(item => item.id === catalog.id);
      if (!current?.publishedShareId) {
        this.error.set(this.sync.error() || 'O catálogo ainda está sincronizando. Tente novamente em instantes.');
        return;
      }
      if (!await this.router.navigate(['/shared', current.publishedShareId])) {
        throw new Error('Não foi possível abrir o link do catálogo.');
      }
    } catch (error) {
      console.error('Não foi possível compartilhar o catálogo.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível compartilhar o catálogo.');
    } finally {
      this.busy.set(false);
    }
  }
}
