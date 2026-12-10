import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ExerciseCatalog } from '../../core/models';
import { WorkoutStore } from '../../core/workout-store.service';
import { catalogTemplate, ImportedExercise, readCatalogWorkbook } from '../../core/catalog-import';
import { CatalogShareService } from '../../core/catalog-share.service';
import { SyncService } from '../../core/sync.service';
import { equipmentCategoryLabel } from '../../core/labels';
import { LoadingIndicator } from '../../shared/loading-indicator';
import { ExerciseGifPicker } from '../../shared/exercise-gif-picker';

@Component({
  selector: 'app-catalogs',
  imports: [FormsModule, RouterLink, LoadingIndicator, ExerciseGifPicker],
  templateUrl: './catalogs.html',
  styleUrl: './catalogs.scss'
})
export class CatalogsPage {
  readonly store = inject(WorkoutStore);
  readonly sync = inject(SyncService);
  private readonly shares = inject(CatalogShareService);
  readonly editing = signal<ExerciseCatalog | null>(null);
  readonly creating = signal(false);
  readonly name = signal('');
  readonly gyms = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly busyMessage = signal('Salvando catálogo...');
  readonly duplicate = signal<ExerciseCatalog | null>(null);
  readonly imported = signal<{ exercise: ImportedExercise; selected: boolean }[]>([]);
  readonly gifIndex = signal<number | null>(null);
  readonly gifWorking = signal(false);
  readonly unpublishing = signal<string | null>(null);
  readonly equipmentLabel = equipmentCategoryLabel;
  readonly merging = signal(false);
  readonly mergeCatalogIds = signal<string[]>([]);
  readonly mergeRows = signal<{ catalogId: string; exerciseId: string; selected: boolean }[]>([]);

  create(): void {
    this.merging.set(false);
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
    this.merging.set(false);
    this.editing.set(catalog);
    this.duplicate.set(null);
    this.name.set(catalog.name);
    this.gyms.set(catalog.gymNames.join('; '));
    this.error.set('');
    this.imported.set([]);
    this.creating.set(true);
  }

  copy(catalog: ExerciseCatalog): void {
    this.merging.set(false);
    this.editing.set(null);
    this.duplicate.set(catalog);
    this.name.set(`${catalog.name} - cópia`);
    this.gyms.set(catalog.gymNames.join('; '));
    this.error.set('');
    this.imported.set([]);
    this.creating.set(true);
  }

  startMerge(): void {
    this.creating.set(false);
    this.merging.set(true);
    this.mergeCatalogIds.set([]);
    this.mergeRows.set([]);
    this.name.set('');
    this.gyms.set('');
    this.error.set('');
  }

  toggleMergeCatalog(id: string, selected: boolean): void {
    const ids = selected ? [...this.mergeCatalogIds(), id] : this.mergeCatalogIds().filter(item => item !== id);
    if (ids.length > 2) return;
    const previousRows = this.mergeRows();
    const catalogs = ids.map(catalogId => this.store.catalogs().find(catalog => catalog.id === catalogId))
      .filter((catalog): catalog is ExerciseCatalog => !!catalog);
    this.mergeCatalogIds.set(ids);
    this.mergeRows.set(catalogs.flatMap(catalog => catalog.exerciseIds.map(exerciseId => ({
      catalogId: catalog.id, exerciseId,
      selected: previousRows.find(row => row.catalogId === catalog.id && row.exerciseId === exerciseId)?.selected ?? true
    }))));
    this.gyms.set([...new Set(catalogs.flatMap(catalog => catalog.gymNames))].join('; '));
    this.error.set('');
  }

  toggleMergeExercise(catalogId: string, exerciseId: string, selected: boolean): void {
    this.mergeRows.update(rows => rows.map(row =>
      row.catalogId === catalogId && row.exerciseId === exerciseId ? { ...row, selected } : row));
  }

  async saveMerge(): Promise<void> {
    if (this.busy()) return;
    this.busyMessage.set('Unindo os catálogos...');
    this.busy.set(true);
    this.error.set('');
    try {
      const sources = this.mergeCatalogIds().map(catalogId => ({
        catalogId, exerciseIds: this.mergeRows()
          .filter(row => row.catalogId === catalogId && row.selected).map(row => row.exerciseId)
      }));
      await this.store.mergeCatalogs(sources, this.name(), this.gyms().split(';'));
      this.merging.set(false);
    } catch (error) {
      console.error('Não foi possível unir os catálogos.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível unir os catálogos. Tente novamente.');
    } finally {
      this.busy.set(false);
    }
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
        await this.store.saveCatalog({ ...current, name: this.name(), gymNames });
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
        this.create();
        this.name.set(file.name.replace(/\.xlsx$/i, ''));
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

  async publish(catalog: ExerciseCatalog): Promise<void> {
    if (this.busy()) return;
    if (!this.sync.userName() || !this.sync.online()) {
      this.error.set('Entre na sua conta e conecte-se à internet para publicar.');
      return;
    }
    this.busyMessage.set('Publicando catálogo...');
    this.busy.set(true);
    this.error.set('');
    try {
      await this.shares.publish(catalog);
    } catch (error) {
      console.error('Não foi possível publicar o catálogo.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível publicar o catálogo.');
    } finally {
      this.busy.set(false);
    }
  }

  async unpublish(catalog: ExerciseCatalog): Promise<void> {
    if (this.busy()) return;
    this.busyMessage.set('Despublicando catálogo...');
    this.busy.set(true);
    this.error.set('');
    try {
      await this.shares.unpublish(catalog);
      this.unpublishing.set(null);
    } catch (error) {
      console.error('Não foi possível despublicar o catálogo.', error);
      this.error.set(error instanceof Error ? error.message : 'Não foi possível despublicar o catálogo.');
    } finally {
      this.busy.set(false);
    }
  }
}
