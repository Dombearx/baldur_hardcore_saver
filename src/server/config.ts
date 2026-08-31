import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppConfig } from '../shared/types.js';
import { appDataDir, defaultBackupRoot, detectDefaultSavegamesPath } from './paths.js';
import { log } from './logger.js';

const CONFIG_FILE = 'config.json';

export function configPath(): string {
  return path.join(appDataDir(), CONFIG_FILE);
}

export function defaultConfig(): AppConfig {
  return {
    savegamesPath: process.env.BG3_SAVES_PATH ?? null,
    backupRoot: defaultBackupRoot(),
    watchMode: 'honour',
    trackedSlots: [],
    maxBackupsPerSlot: 50,
    autoWatch: true,
    backupBeforeRestore: true,
  };
}

function sanitize(raw: unknown, base: AppConfig): AppConfig {
  const input = (raw ?? {}) as Partial<AppConfig>;
  const watchMode =
    input.watchMode === 'all' || input.watchMode === 'selected' || input.watchMode === 'honour'
      ? input.watchMode
      : base.watchMode;
  const maxBackups =
    typeof input.maxBackupsPerSlot === 'number' && Number.isFinite(input.maxBackupsPerSlot)
      ? Math.max(0, Math.floor(input.maxBackupsPerSlot))
      : base.maxBackupsPerSlot;
  return {
    savegamesPath:
      typeof input.savegamesPath === 'string' && input.savegamesPath.trim().length > 0
        ? input.savegamesPath
        : input.savegamesPath === null
          ? null
          : base.savegamesPath,
    backupRoot:
      typeof input.backupRoot === 'string' && input.backupRoot.trim().length > 0
        ? input.backupRoot
        : base.backupRoot,
    watchMode,
    trackedSlots: Array.isArray(input.trackedSlots)
      ? input.trackedSlots.filter((slot): slot is string => typeof slot === 'string')
      : base.trackedSlots,
    maxBackupsPerSlot: maxBackups,
    autoWatch: typeof input.autoWatch === 'boolean' ? input.autoWatch : base.autoWatch,
    backupBeforeRestore:
      typeof input.backupBeforeRestore === 'boolean'
        ? input.backupBeforeRestore
        : base.backupBeforeRestore,
  };
}

/**
 * Wczytuje konfigurację z dysku. Przy pierwszym uruchomieniu próbuje sama
 * wykryć katalog zapisów i zapisuje wynik, żeby użytkownik nie musiał nic klikać.
 */
export async function loadConfig(): Promise<AppConfig> {
  const base = defaultConfig();
  let config = base;
  try {
    const raw = await fs.readFile(configPath(), 'utf8');
    config = sanitize(JSON.parse(raw), base);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      log.warn('Nie udało się wczytać konfiguracji, używam domyślnej:', error);
    }
  }
  if (!config.savegamesPath) {
    const detected = await detectDefaultSavegamesPath();
    if (detected) {
      config = { ...config, savegamesPath: detected };
      await saveConfig(config);
      log.info('Wykryto katalog zapisów:', detected);
    }
  }
  return config;
}

export async function saveConfig(config: AppConfig): Promise<AppConfig> {
  await fs.mkdir(appDataDir(), { recursive: true });
  await fs.writeFile(configPath(), `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  return config;
}

export function mergeConfig(current: AppConfig, patch: unknown): AppConfig {
  return sanitize(patch, current);
}
