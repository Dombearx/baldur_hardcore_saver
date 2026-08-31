import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BackupEntry, BackupIndex, BackupOrigin, RestoreResult } from '../shared/types.js';
import { log } from './logger.js';
import {
  detectHonourMode,
  displayName,
  hashFile,
  readSaveFolder,
  waitForStableFile,
} from './saves.js';

const INDEX_FILE = 'index.json';
const ENTRY_FILE = 'backup.json';

export class BackupError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'BackupError';
  }
}

/** Zamienia nazwę katalogu zapisu na nazwę bezpieczną dla systemu plików. */
export function safeName(value: string): string {
  const cleaned = value.replace(/[<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '');
  return cleaned.length > 0 ? cleaned.slice(0, 120) : 'save';
}

function timestampId(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.stat(target);
    return true;
  } catch {
    return false;
  }
}

async function directorySize(target: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(target, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      total += await directorySize(full);
    } else if (entry.isFile()) {
      try {
        total += (await fs.stat(full)).size;
      } catch {
        // pomijamy pliki, które zniknęły w trakcie liczenia
      }
    }
  }
  return total;
}

export interface CaptureOptions {
  origin?: BackupOrigin;
  note?: string;
  /** Czekaj, aż gra skończy zapisywać .lsv (domyślnie tak). */
  waitForStable?: boolean;
  stableMs?: number;
  /** Zapisz kopię nawet, gdy identyczny hash już istnieje. */
  allowDuplicate?: boolean;
}

export interface CaptureResult {
  backup: BackupEntry | null;
  /** Ustawione, gdy pominęliśmy kopię, bo taki sam zapis już mamy. */
  duplicateOf?: BackupEntry;
  reason?: string;
}

/**
 * Magazyn kopii zapasowych. Układ na dysku:
 *   <backupRoot>/index.json
 *   <backupRoot>/<slot>/<backupId>/{Save.lsv, Save.webp, meta.lsf, backup.json}
 * Sidecar backup.json pozwala odbudować indeks, gdyby ten został skasowany.
 */
export class BackupStore extends EventEmitter {
  private entries: BackupEntry[] = [];
  private loaded = false;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(public root: string) {
    super();
  }

  setRoot(root: string): void {
    if (root === this.root) return;
    this.root = root;
    this.loaded = false;
    this.entries = [];
  }

  private indexPath(): string {
    return path.join(this.root, INDEX_FILE);
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    await fs.mkdir(this.root, { recursive: true });
    try {
      const raw = await fs.readFile(this.indexPath(), 'utf8');
      const parsed = JSON.parse(raw) as BackupIndex;
      this.entries = Array.isArray(parsed.backups) ? parsed.backups : [];
      this.loaded = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        log.warn('Uszkodzony index.json - odbudowuje indeks z katalogow kopii.');
      }
      this.entries = await this.rebuildFromDisk();
      this.loaded = true;
      if (this.entries.length > 0) await this.persist();
    }
    await this.dropMissing();
  }

  /** Odtwarza indeks na podstawie plików backup.json leżących przy kopiach. */
  private async rebuildFromDisk(): Promise<BackupEntry[]> {
    const restored: BackupEntry[] = [];
    let slotDirs;
    try {
      slotDirs = await fs.readdir(this.root, { withFileTypes: true });
    } catch {
      return restored;
    }
    for (const slotDir of slotDirs) {
      if (!slotDir.isDirectory()) continue;
      const slotPath = path.join(this.root, slotDir.name);
      let backupDirs;
      try {
        backupDirs = await fs.readdir(slotPath, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const backupDir of backupDirs) {
        if (!backupDir.isDirectory()) continue;
        try {
          const raw = await fs.readFile(path.join(slotPath, backupDir.name, ENTRY_FILE), 'utf8');
          restored.push(JSON.parse(raw) as BackupEntry);
        } catch {
          // katalog bez sidecara - pomijamy
        }
      }
    }
    return restored.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  }

  /** Usuwa z indeksu wpisy, których katalogi zniknęły z dysku. */
  private async dropMissing(): Promise<void> {
    const alive: BackupEntry[] = [];
    for (const entry of this.entries) {
      if (await pathExists(this.entryDir(entry))) alive.push(entry);
    }
    if (alive.length !== this.entries.length) {
      this.entries = alive;
      await this.persist();
    }
  }

  private async persist(): Promise<void> {
    const index: BackupIndex = { version: 1, backups: this.entries };
    const payload = `${JSON.stringify(index, null, 2)}\n`;
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(this.root, { recursive: true });
      const tmp = `${this.indexPath()}.tmp`;
      await fs.writeFile(tmp, payload, 'utf8');
      await fs.rename(tmp, this.indexPath());
    });
    await this.writeQueue;
  }

  entryDir(entry: BackupEntry): string {
    return path.join(this.root, safeName(entry.slotId), entry.id);
  }

  list(slotId?: string): BackupEntry[] {
    const all = slotId ? this.entries.filter((entry) => entry.slotId === slotId) : this.entries;
    return [...all].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  }

  get(id: string): BackupEntry | undefined {
    return this.entries.find((entry) => entry.id === id);
  }

  countForSlot(slotId: string): number {
    return this.entries.filter((entry) => entry.slotId === slotId).length;
  }

  async usageBytes(): Promise<number> {
    return directorySize(this.root);
  }

  /** Robi kopię katalogu zapisu. Pomija zapis, jeśli identyczny .lsv już mamy. */
  async capture(slotFolderPath: string, options: CaptureOptions = {}): Promise<CaptureResult> {
    await this.load();
    const folder = await readSaveFolder(slotFolderPath);
    if (!folder) throw new BackupError(`Nie znaleziono katalogu zapisu: ${slotFolderPath}`, 404);
    if (!folder.lsvFile) throw new BackupError('Katalog zapisu nie zawiera pliku .lsv', 422);

    const lsvPath = path.join(folder.folderPath, folder.lsvFile);
    if (options.waitForStable !== false) {
      const stable = await waitForStableFile(lsvPath, { stableMs: options.stableMs ?? 1500 });
      if (!stable) {
        return { backup: null, reason: 'Zapis nadal sie zmienia - kopia pominieta.' };
      }
    }

    const hash = await hashFile(lsvPath);
    if (!options.allowDuplicate) {
      const duplicate = this.entries.find(
        (entry) => entry.slotId === folder.id && entry.hash === hash,
      );
      if (duplicate) return { backup: null, duplicateOf: duplicate };
    }

    const now = new Date();
    const id = `${timestampId(now)}-${hash.slice(0, 8)}`;
    const slotDir = path.join(this.root, safeName(folder.id));
    const finalDir = path.join(slotDir, id);
    if (await pathExists(finalDir)) {
      const existing = this.get(id);
      if (existing) return { backup: null, duplicateOf: existing };
      await fs.rm(finalDir, { recursive: true, force: true });
    }
    const tempDir = path.join(slotDir, `.tmp-${id}`);
    await fs.mkdir(tempDir, { recursive: true });

    try {
      for (const file of folder.files) {
        await fs.copyFile(path.join(folder.folderPath, file), path.join(tempDir, file));
      }
      // Jeśli gra nadpisała .lsv w trakcie kopiowania, kopia byłaby niespójna.
      const copiedHash = await hashFile(path.join(tempDir, folder.lsvFile));
      if (copiedHash !== hash) {
        await fs.rm(tempDir, { recursive: true, force: true });
        return { backup: null, reason: 'Zapis zmienil sie w trakcie kopiowania.' };
      }

      const entry: BackupEntry = {
        id,
        slotId: folder.id,
        saveName: displayName(folder.id),
        hash,
        sizeBytes: folder.sizeBytes,
        capturedAt: now.toISOString(),
        savedAt: new Date(folder.savedAt || now.getTime()).toISOString(),
        files: folder.files,
        screenshotFile: folder.screenshotFile,
        lsvFile: folder.lsvFile,
        note: options.note ?? '',
        pinned: false,
        origin: options.origin ?? 'manual',
        isHonour: await detectHonourMode(folder),
      };
      await fs.writeFile(
        path.join(tempDir, ENTRY_FILE),
        `${JSON.stringify(entry, null, 2)}\n`,
        'utf8',
      );
      await fs.rename(tempDir, finalDir);

      this.entries.push(entry);
      await this.persist();
      this.emit('backup-created', entry);
      log.info(`Zapisano kopie ${entry.id} (slot: ${entry.slotId}, zrodlo: ${entry.origin}).`);
      return { backup: entry };
    } catch (error) {
      await fs.rm(tempDir, { recursive: true, force: true });
      throw error;
    }
  }

  /**
   * Przywraca kopię do katalogu zapisów gry. Podmiana idzie przez katalog
   * tymczasowy, żeby przerwana operacja nie zostawiła gry bez zapisu.
   */
  async restore(
    id: string,
    savegamesPath: string,
    options: { backupCurrent?: boolean } = {},
  ): Promise<RestoreResult> {
    await this.load();
    const entry = this.get(id);
    if (!entry) throw new BackupError(`Nie ma kopii o identyfikatorze ${id}`, 404);
    const sourceDir = this.entryDir(entry);
    if (!(await pathExists(sourceDir))) {
      throw new BackupError('Katalog kopii zniknal z dysku', 410);
    }
    if (!savegamesPath) throw new BackupError('Nie ustawiono katalogu zapisow gry', 409);

    const targetDir = path.join(savegamesPath, entry.slotId);
    let safetyBackup: BackupEntry | null = null;
    if (options.backupCurrent !== false && (await pathExists(targetDir))) {
      const current = await readSaveFolder(targetDir);
      if (current?.lsvFile) {
        const result = await this.capture(targetDir, {
          origin: 'pre-restore',
          note: 'Automatyczna kopia stanu sprzed wczytania',
          waitForStable: false,
        });
        safetyBackup = result.backup ?? result.duplicateOf ?? null;
      }
    }

    const stagingDir = path.join(savegamesPath, `.bg3restore-${entry.id}`);
    const retiredDir = path.join(savegamesPath, `.bg3old-${entry.id}-${Date.now()}`);
    await fs.rm(stagingDir, { recursive: true, force: true });
    await fs.mkdir(stagingDir, { recursive: true });

    const savedAt = new Date(Date.parse(entry.savedAt) || Date.now());
    try {
      for (const file of entry.files) {
        if (file === ENTRY_FILE) continue;
        const from = path.join(sourceDir, file);
        if (!(await pathExists(from))) continue;
        const to = path.join(stagingDir, file);
        await fs.copyFile(from, to);
        // Gra sortuje zapisy po czasie pliku - odtwarzamy oryginalny mtime.
        await fs.utimes(to, savedAt, savedAt);
      }

      const hadTarget = await pathExists(targetDir);
      if (hadTarget) await fs.rename(targetDir, retiredDir);
      try {
        await fs.rename(stagingDir, targetDir);
      } catch (error) {
        if (hadTarget) await fs.rename(retiredDir, targetDir);
        throw error;
      }
      await fs.rm(retiredDir, { recursive: true, force: true });
    } finally {
      await fs.rm(stagingDir, { recursive: true, force: true });
    }

    this.emit('restored', { backupId: entry.id, slotId: entry.slotId });
    log.info(`Przywrocono kopie ${entry.id} do ${targetDir}.`);
    return { restored: entry, safetyBackup };
  }

  async update(id: string, patch: { note?: string; pinned?: boolean }): Promise<BackupEntry> {
    await this.load();
    const entry = this.get(id);
    if (!entry) throw new BackupError(`Nie ma kopii o identyfikatorze ${id}`, 404);
    if (typeof patch.note === 'string') entry.note = patch.note.slice(0, 500);
    if (typeof patch.pinned === 'boolean') entry.pinned = patch.pinned;
    await this.persist();
    try {
      await fs.writeFile(
        path.join(this.entryDir(entry), ENTRY_FILE),
        `${JSON.stringify(entry, null, 2)}\n`,
        'utf8',
      );
    } catch {
      // sidecar jest pomocniczy - brak zapisu nie unieważnia indeksu
    }
    this.emit('backup-updated', entry);
    return entry;
  }

  async remove(id: string): Promise<void> {
    await this.load();
    const entry = this.get(id);
    if (!entry) throw new BackupError(`Nie ma kopii o identyfikatorze ${id}`, 404);
    await fs.rm(this.entryDir(entry), { recursive: true, force: true });
    this.entries = this.entries.filter((item) => item.id !== id);
    await this.persist();
    this.emit('backup-deleted', id);
  }

  /** Zostawia `max` najnowszych kopii slotu; przypięte kopie są chronione. */
  async prune(slotId: string, max: number): Promise<BackupEntry[]> {
    await this.load();
    if (max <= 0) return [];
    const candidates = this.list(slotId).filter((entry) => !entry.pinned);
    const removable = candidates.slice(max);
    for (const entry of removable) {
      await fs.rm(this.entryDir(entry), { recursive: true, force: true });
      this.entries = this.entries.filter((item) => item.id !== entry.id);
      this.emit('backup-deleted', entry.id);
    }
    if (removable.length > 0) {
      await this.persist();
      log.info(`Usunieto ${removable.length} starych kopii slotu ${slotId}.`);
    }
    return removable;
  }
}
