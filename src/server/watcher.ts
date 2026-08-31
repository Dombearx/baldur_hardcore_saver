import { EventEmitter } from 'node:events';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { AppConfig, SaveSlot } from '../shared/types.js';
import type { BackupStore } from './backups.js';
import { log } from './logger.js';
import { detectHonourMode, readSaveFolder } from './saves.js';

/** Katalogi robocze tworzone przez samą aplikację podczas przywracania. */
const INTERNAL_PREFIX = '.bg3';

export interface WatcherDeps {
  store: BackupStore;
  getConfig: () => AppConfig;
}

/**
 * Obserwuje katalog Savegames/Story i tworzy kopię za każdym razem, gdy gra
 * nadpisze śledzony zapis. Zdarzenia z systemu plików są zbierane per slot
 * i wykonywane szeregowo – gra potrafi wyemitować kilkanaście zdarzeń na jeden zapis.
 */
export class SaveWatcher extends EventEmitter {
  private watcher: FSWatcher | null = null;
  private timers = new Map<string, NodeJS.Timeout>();
  private queue: Promise<unknown> = Promise.resolve();
  private mutedUntil = new Map<string, number>();
  private watchedPath: string | null = null;

  /** Opóźnienie między ostatnim zdarzeniem FS a próbą kopiowania. */
  debounceMs = 1200;

  constructor(private deps: WatcherDeps) {
    super();
  }

  get watching(): boolean {
    return this.watcher !== null;
  }

  get currentPath(): string | null {
    return this.watchedPath;
  }

  /** Wycisza slot na zadany czas – używane przy przywracaniu, żeby nie robić kopii własnej operacji. */
  mute(slotId: string, ms: number): void {
    this.mutedUntil.set(slotId, Date.now() + ms);
  }

  private isMuted(slotId: string): boolean {
    const until = this.mutedUntil.get(slotId);
    if (!until) return false;
    if (Date.now() > until) {
      this.mutedUntil.delete(slotId);
      return false;
    }
    return true;
  }

  /** Decyduje, czy dany slot podlega automatycznemu backupowi. */
  shouldTrack(slotId: string, isHonour: boolean): boolean {
    const config = this.deps.getConfig();
    if (config.trackedSlots.includes(slotId)) return true;
    switch (config.watchMode) {
      case 'all':
        return true;
      case 'selected':
        return false;
      case 'honour':
      default:
        return isHonour;
    }
  }

  async start(): Promise<void> {
    const config = this.deps.getConfig();
    const savegamesPath = config.savegamesPath;
    if (!savegamesPath) throw new Error('Nie ustawiono katalogu zapisow gry.');
    await this.stop();

    this.watchedPath = savegamesPath;
    this.watcher = chokidar.watch(savegamesPath, {
      depth: 1,
      ignoreInitial: true,
      followSymlinks: false,
      awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 200 },
    });

    this.watcher.on('add', (file) => this.onFileEvent(file));
    this.watcher.on('change', (file) => this.onFileEvent(file));
    this.watcher.on('addDir', () => this.emit('slots-changed'));
    this.watcher.on('unlinkDir', () => this.emit('slots-changed'));
    this.watcher.on('error', (error) => {
      log.error('Watcher:', error);
      this.emit('watch-error', error instanceof Error ? error.message : String(error));
    });

    await new Promise<void>((resolve) => {
      this.watcher?.once('ready', () => resolve());
      // chokidar bywa gotowy zanim podepniemy handler – nie blokujemy startu
      setTimeout(resolve, 3000);
    });

    log.info('Obserwuje katalog zapisow:', savegamesPath);
    this.emit('watching', true);
  }

  async stop(): Promise<void> {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
      this.watchedPath = null;
      this.emit('watching', false);
    }
  }

  private onFileEvent(filePath: string): void {
    const root = this.watchedPath;
    if (!root) return;
    const relative = path.relative(root, filePath);
    const [slotId] = relative.split(path.sep);
    if (!slotId || slotId.startsWith(INTERNAL_PREFIX) || slotId === '..') return;
    if (!filePath.toLowerCase().endsWith('.lsv')) return;

    const existing = this.timers.get(slotId);
    if (existing) clearTimeout(existing);
    this.timers.set(
      slotId,
      setTimeout(() => {
        this.timers.delete(slotId);
        this.enqueue(slotId);
      }, this.debounceMs),
    );
  }

  private enqueue(slotId: string): void {
    this.queue = this.queue.then(() => this.captureSlot(slotId)).catch((error) => {
      log.error('Nieudana kopia zapasowa:', error);
      this.emit('watch-error', error instanceof Error ? error.message : String(error));
    });
  }

  /** Robi kopię slotu, o ile podlega śledzeniu i nie jest wyciszony. */
  async captureSlot(slotId: string): Promise<void> {
    const config = this.deps.getConfig();
    if (!config.savegamesPath) return;
    if (this.isMuted(slotId)) {
      log.info(`Slot ${slotId} jest wyciszony - pomijam kopie.`);
      return;
    }
    const folderPath = path.join(config.savegamesPath, slotId);
    const folder = await readSaveFolder(folderPath);
    if (!folder || !folder.lsvFile) return;
    const isHonour = await detectHonourMode(folder);
    if (!this.shouldTrack(slotId, isHonour)) return;

    const result = await this.deps.store.capture(folderPath, { origin: 'auto' });
    if (result.backup) {
      await this.deps.store.prune(slotId, config.maxBackupsPerSlot);
    }
  }

  /** Kopia stanu zastanego przy starcie – pierwszy zapis nie umknie. */
  async captureExisting(slots: SaveSlot[]): Promise<void> {
    for (const slot of slots) {
      if (!this.shouldTrack(slot.id, slot.isHonour)) continue;
      try {
        await this.deps.store.capture(slot.folderPath, {
          origin: 'auto',
          waitForStable: false,
        });
      } catch (error) {
        log.warn(`Nie udalo sie zrobic kopii startowej slotu ${slot.id}:`, error);
      }
    }
  }
}
