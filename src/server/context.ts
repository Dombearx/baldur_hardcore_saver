import type { AppConfig, ServerEvent } from '../shared/types.js';
import { BackupStore } from './backups.js';
import { loadConfig, saveConfig } from './config.js';
import { log } from './logger.js';
import { SaveWatcher } from './watcher.js';

/** Stan aplikacji współdzielony przez wszystkie trasy HTTP. */
export class AppContext {
  readonly store: BackupStore;
  readonly watcher: SaveWatcher;
  private listeners = new Set<(event: ServerEvent) => void>();
  lastEventAt: string | null = null;
  lastError: string | null = null;

  private constructor(private currentConfig: AppConfig) {
    this.store = new BackupStore(currentConfig.backupRoot);
    this.watcher = new SaveWatcher({
      store: this.store,
      getConfig: () => this.currentConfig,
    });

    this.store.on('backup-created', (backup) => this.publish({ type: 'backup-created', backup }));
    this.store.on('backup-updated', (backup) => this.publish({ type: 'backup-updated', backup }));
    this.store.on('backup-deleted', (id: string) => this.publish({ type: 'backup-deleted', id }));
    this.store.on('restored', (payload: { backupId: string; slotId: string }) =>
      this.publish({ type: 'restored', ...payload }),
    );
    this.watcher.on('watching', (watching: boolean) => this.publish({ type: 'watching', watching }));
    this.watcher.on('slots-changed', () => this.publish({ type: 'slots-changed' }));
    this.watcher.on('watch-error', (message: string) => {
      this.lastError = message;
      this.publish({ type: 'error', message });
    });
  }

  static async create(): Promise<AppContext> {
    const config = await loadConfig();
    const context = new AppContext(config);
    await context.store.load();
    return context;
  }

  get config(): AppConfig {
    return this.currentConfig;
  }

  /** Zapisuje nową konfigurację i, jeśli trzeba, przepina magazyn oraz watcher. */
  async updateConfig(next: AppConfig): Promise<AppConfig> {
    const previous = this.currentConfig;
    this.currentConfig = await saveConfig(next);
    if (previous.backupRoot !== next.backupRoot) {
      this.store.setRoot(next.backupRoot);
      await this.store.load();
    }
    if (this.watcher.watching && previous.savegamesPath !== next.savegamesPath) {
      await this.watcher.stop();
      if (next.savegamesPath) await this.watcher.start();
    }
    return this.currentConfig;
  }

  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(event: ServerEvent): void {
    this.lastEventAt = new Date().toISOString();
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        log.warn('Nie udalo sie wyslac zdarzenia do klienta:', error);
      }
    }
  }
}
