/** Typy współdzielone między serwerem (Node) a interfejsem (React). */

export type WatchMode = 'honour' | 'all' | 'selected';

export interface AppConfig {
  /** Katalog .../PlayerProfiles/<Profil>/Savegames/Story */
  savegamesPath: string | null;
  /** Katalog, w którym trzymamy kopie zapasowe. */
  backupRoot: string;
  /** Które sloty backupować automatycznie. */
  watchMode: WatchMode;
  /** Identyfikatory slotów śledzonych ręcznie (watchMode === 'selected'). */
  trackedSlots: string[];
  /** Ile kopii trzymać na slot (0 = bez limitu). Przypięte kopie nie są usuwane. */
  maxBackupsPerSlot: number;
  /** Czy watcher ma startować razem z aplikacją. */
  autoWatch: boolean;
  /** Czy przed przywróceniem zrobić snapshot aktualnego stanu slotu. */
  backupBeforeRestore: boolean;
}

/** Zapis gry widziany w katalogu Savegames/Story. */
export interface SaveSlot {
  /** Nazwa katalogu zapisu – stabilny identyfikator. */
  id: string;
  /** Nazwa pokazywana użytkownikowi. */
  name: string;
  folderPath: string;
  lsvFile: string | null;
  screenshotFile: string | null;
  hasMeta: boolean;
  sizeBytes: number;
  /** mtime pliku .lsv (ms). */
  savedAt: number;
  /** Heurystyczne rozpoznanie trybu Honour. */
  isHonour: boolean;
  /** Czy slot jest aktualnie śledzony przez watcher. */
  tracked: boolean;
  /** Liczba posiadanych kopii zapasowych. */
  backupCount: number;
}

export type BackupOrigin = 'auto' | 'manual' | 'pre-restore';

/** Pojedyncza kopia zapasowa katalogu zapisu. */
export interface BackupEntry {
  id: string;
  /** Nazwa katalogu zapisu, z którego powstała kopia. */
  slotId: string;
  saveName: string;
  /** sha256 pliku .lsv – klucz deduplikacji. */
  hash: string;
  sizeBytes: number;
  /** Kiedy zrobiliśmy kopię (ISO). */
  capturedAt: string;
  /** mtime oryginalnego .lsv (ISO) – "czas zapisu w grze". */
  savedAt: string;
  /** Pliki wchodzące w skład kopii (nazwy względem katalogu kopii). */
  files: string[];
  screenshotFile: string | null;
  lsvFile: string | null;
  note: string;
  pinned: boolean;
  origin: BackupOrigin;
  isHonour: boolean;
}

export interface BackupIndex {
  version: 1;
  backups: BackupEntry[];
}

export interface StatusPayload {
  /** Wartość process.platform z serwera, np. 'win32'. */
  platform: string;
  isWindows: boolean;
  watching: boolean;
  gameRunning: boolean | null;
  config: AppConfig;
  savegamesPathExists: boolean;
  detectedProfiles: DetectedProfile[];
  backupUsageBytes: number;
  backupCount: number;
  lastEventAt: string | null;
  lastError: string | null;
}

export interface DetectedProfile {
  profileName: string;
  storyPath: string;
  saveCount: number;
}

export type ServerEvent =
  | { type: 'backup-created'; backup: BackupEntry }
  | { type: 'backup-deleted'; id: string }
  | { type: 'backup-updated'; backup: BackupEntry }
  | { type: 'slots-changed' }
  | { type: 'watching'; watching: boolean }
  | { type: 'restored'; backupId: string; slotId: string }
  | { type: 'error'; message: string };

export interface RestoreResult {
  restored: BackupEntry;
  /** Snapshot stanu sprzed przywrócenia, jeśli powstał. */
  safetyBackup: BackupEntry | null;
}
