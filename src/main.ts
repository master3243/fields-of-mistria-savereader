import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { bootstrapApplication } from '@angular/platform-browser';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TabsModule } from 'primeng/tabs';
import { providePrimeNG } from 'primeng/config';
import Aura from '@primeuix/themes/aura';
import { version } from '../package.json';
import { Catalog, Chest, ItemRow, Snapshot, openSave } from './save-reader';
import { InventoryTableComponent } from './inventory-table';
import { ChestMapComponent } from './chest-map';
import { loadBundledArtworkArchive } from './encrypted-assets';
import { requestDesktopSave } from './desktop-save';

interface MapSelection {
  chest: Chest;
  from: ItemRow;
}

function releaseArtwork(icons: Map<string, string>): void {
  for (const url of new Set(icons.values())) URL.revokeObjectURL(url);
}

@Component({
  selector: 'mistria-root',
  imports: [ButtonModule, CardModule, ChestMapComponent, DatePipe, DecimalPipe, DialogModule,
    InputTextModule, InventoryTableComponent, MessageModule, TabsModule],
  templateUrl: './app.html',
})
export class App {
  readonly appVersion = version;
  readonly saveLocation = '%LOCALAPPDATA%\\FieldsOfMistria\\saves';
  readonly copyStatus = signal<'copied' | 'failed' | ''>('');
  readonly snapshot = signal<Snapshot | undefined>(undefined);
  readonly activeTab = signal<string | number>('items');
  readonly search = signal('');
  readonly reading = signal(false);
  readonly dragDepth = signal(0);
  readonly error = signal('');
  readonly artwork = signal(new Map<string, string>());
  readonly mapSelection = signal<MapSelection | undefined>(undefined);
  readonly mapArea = computed(() => {
    const chest = this.mapSelection()?.chest;
    return chest ? this.snapshot()?.maps.get(chest.areaKey) : undefined;
  });
  readonly mapContents = computed(() => {
    const id = this.mapSelection()?.chest.id;
    return this.snapshot()?.rows.filter((row) => row.chest.id === id) ?? [];
  });
  readonly mapItem = computed(() => {
    const selection = this.mapSelection();
    if (!selection) return;
    const matches = this.mapContents().filter((row) => row.itemId === selection.from.itemId);
    if (!matches.length) return;
    if (selection.from.variant) return matches.find((row) => row.variant === selection.from.variant) ?? matches[0];
    return { ...matches[0], quantity: matches.reduce((total, row) => total + row.quantity, 0) };
  });
  readonly filtered = computed(() => {
    const terms = this.search().trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (this.snapshot()?.rows ?? []).filter((row) => {
      const haystack = `${row.name} ${row.itemId} ${row.area} ${row.chestLabel} ${row.position} ${row.variant}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  });
  readonly donationCount = computed(() => new Set(this.snapshot()?.undonated.map((row) => row.itemId)).size);
  private catalog?: Promise<Catalog>;
  private loadVersion = 0;
  private artworkVersion = 0;
  private copyStatusTimeout?: number;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.loadVersion++;
      this.artworkVersion++;
      window.clearTimeout(this.copyStatusTimeout);
      releaseArtwork(this.artwork());
    });
    const save = requestDesktopSave();
    if (save) {
      const version = this.loadVersion;
      this.reading.set(true);
      void save.then((file) => {
        if (version === this.loadVersion) return this.read(file);
      }, (error: unknown) => {
        if (version !== this.loadVersion) return;
        this.reading.set(false);
        this.error.set(error instanceof Error ? error.message : 'Could not open the latest local save.');
      });
    }
  }

  private loadCatalog(): Promise<Catalog> {
    this.catalog ??= fetch(new URL('catalog.json', document.baseURI))
      .then((response) => {
        if (!response.ok) throw new Error('The site’s game catalog could not be loaded.');
        return response.json() as Promise<Catalog>;
      })
      .catch((error: unknown) => {
        this.catalog = undefined;
        throw error;
      });
    return this.catalog;
  }

  chooseFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.read(file);
  }

  async copySaveLocation(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.saveLocation);
      this.copyStatus.set('copied');
    } catch {
      this.copyStatus.set('failed');
    }
    window.clearTimeout(this.copyStatusTimeout);
    this.copyStatusTimeout = window.setTimeout(() => this.copyStatus.set(''), 2200);
  }

  goHome(event: MouseEvent): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.loadVersion++;
    this.reading.set(false);
    this.snapshot.set(undefined);
    this.mapSelection.set(undefined);
    this.activeTab.set('items');
    this.search.set('');
    this.error.set('');
    this.dragDepth.set(0);
    void this.loadArtwork();
  }

  @HostListener('window:dragover', ['$event'])
  allowFileDrop(event: DragEvent): void {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  @HostListener('window:drop', ['$event'])
  drop(event: DragEvent): void {
    const files = event.dataTransfer?.files;
    if (!files?.length) return;
    event.preventDefault();
    this.dragDepth.set(0);
    if (files.length !== 1) {
      this.error.set('Drop one Fields of Mistria save file at a time.');
      return;
    }
    void this.read(files[0]);
  }

  dragEnter(event: DragEvent): void {
    event.preventDefault();
    this.dragDepth.update((value) => value + 1);
  }

  dragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragDepth.update((value) => Math.max(0, value - 1));
  }

  async read(file: File): Promise<void> {
    const version = ++this.loadVersion;
    this.error.set('');
    if (!file.name.toLowerCase().endsWith('.sav')) {
      this.reading.set(false);
      this.error.set('Choose a Fields of Mistria .sav file.');
      return;
    }
    this.reading.set(true);
    try {
      const catalog = await this.loadCatalog();
      const save = await openSave(file, catalog);
      if (version !== this.loadVersion) return;
      this.snapshot.set(save);
      this.mapSelection.set(undefined);
      this.search.set('');
      this.activeTab.set('items');
      void this.loadArtwork();
    } catch (error) {
      if (version === this.loadVersion) {
        const reason = error instanceof Error ? error.message : '';
        this.error.set(`Could not read ${file.name}. ${reason}`.trim());
      }
    } finally {
      if (version === this.loadVersion) this.reading.set(false);
    }
  }

  private async loadArtwork(): Promise<void> {
    const version = ++this.artworkVersion;
    const save = this.snapshot();
    releaseArtwork(this.artwork());
    this.artwork.set(new Map());
    if (!save) return;
    try {
      const [catalog, { readArtwork }, archive] = await Promise.all([
        this.loadCatalog(), import('./icon-archive'), loadBundledArtworkArchive(),
      ]);
      const icons = await readArtwork(archive, catalog, save.rows.map((row) => row.itemId));
      if (version !== this.artworkVersion) {
        releaseArtwork(icons);
        return;
      }
      this.artwork.set(icons);
    } catch (error) {
      if (version === this.artworkVersion) console.error('Could not load bundled item icons.', error);
    }
  }

  openMap(row: ItemRow): void {
    this.mapSelection.set({ chest: row.chest, from: row });
  }

  chooseChest(chest: Chest): void {
    this.mapSelection.update((selection) => selection && { ...selection, chest });
  }

  dialogVisibility(visible: boolean): void {
    if (!visible) this.mapSelection.set(undefined);
  }
}

bootstrapApplication(App, {
  providers: [providePrimeNG({ theme: { preset: Aura, options: { darkModeSelector: false } } })],
}).catch(console.error);
