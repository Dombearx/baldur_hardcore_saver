import { exec } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DetectedProfile } from '../shared/types.js';

const execAsync = promisify(exec);

export const isWindows = process.platform === 'win32';

/** Procesy gry, których obecność blokuje bezpieczne przywracanie zapisu. */
const GAME_PROCESSES = ['bg3.exe', 'bg3_dx11.exe'];

/**
 * Katalogi, w których Larian trzyma profile gracza na Windows.
 * BG3 używa LocalAppData (nie Dokumentów), a przy nietypowej konfiguracji
 * USERPROFILE bywa jedynym wiarygodnym punktem zaczepienia.
 */
function windowsProfileRoots(): string[] {
  const roots: string[] = [];
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) roots.push(localAppData);
  const userProfile = process.env.USERPROFILE ?? os.homedir();
  if (userProfile) roots.push(path.join(userProfile, 'AppData', 'Local'));
  return [...new Set(roots)].map((root) =>
    path.join(root, 'Larian Studios', "Baldur's Gate 3", 'PlayerProfiles'),
  );
}

/** Katalogi kandydujące na PlayerProfiles (Windows + awaryjnie inne systemy). */
export function playerProfilesCandidates(): string[] {
  if (isWindows) return windowsProfileRoots();
  // Poza Windows aplikacja działa wyłącznie na ręcznie wskazanej ścieżce
  // (tryb deweloperski / testy), ale sprawdzamy typowy prefiks Proton.
  const home = os.homedir();
  return [
    path.join(
      home,
      '.steam',
      'steam',
      'steamapps',
      'compatdata',
      '1086940',
      'pfx',
      'drive_c',
      'users',
      'steamuser',
      'AppData',
      'Local',
      'Larian Studios',
      "Baldur's Gate 3",
      'PlayerProfiles',
    ),
  ];
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    const stat = await fs.stat(target);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function countSaves(storyPath: string): Promise<number> {
  try {
    const entries = await fs.readdir(storyPath, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).length;
  } catch {
    return 0;
  }
}

/**
 * Wyszukuje wszystkie profile gracza wraz ze ścieżką do katalogu Savegames/Story.
 * Zwraca listę posortowaną malejąco po liczbie zapisów (najbardziej „żywy” profil pierwszy).
 */
export async function detectProfiles(): Promise<DetectedProfile[]> {
  const found: DetectedProfile[] = [];
  for (const profilesRoot of playerProfilesCandidates()) {
    if (!(await isDirectory(profilesRoot))) continue;
    let entries;
    try {
      entries = await fs.readdir(profilesRoot, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const storyPath = path.join(profilesRoot, entry.name, 'Savegames', 'Story');
      if (!(await isDirectory(storyPath))) continue;
      if (found.some((profile) => profile.storyPath === storyPath)) continue;
      found.push({
        profileName: entry.name,
        storyPath,
        saveCount: await countSaves(storyPath),
      });
    }
  }
  return found.sort((a, b) => b.saveCount - a.saveCount);
}

/** Domyślna ścieżka zapisów: najbogatszy wykryty profil albo null. */
export async function detectDefaultSavegamesPath(): Promise<string | null> {
  const profiles = await detectProfiles();
  return profiles[0]?.storyPath ?? null;
}

/** Katalog na dane aplikacji (konfiguracja). */
export function appDataDir(): string {
  if (process.env.BG3_DATA_DIR) return process.env.BG3_DATA_DIR;
  if (isWindows) {
    const base = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'BG3HonorSaver');
  }
  return path.join(os.homedir(), '.local', 'share', 'bg3-honor-saver');
}

/** Domyślny katalog kopii zapasowych – widoczny dla użytkownika w Dokumentach. */
export function defaultBackupRoot(): string {
  if (process.env.BG3_BACKUP_ROOT) return process.env.BG3_BACKUP_ROOT;
  if (isWindows) {
    const userProfile = process.env.USERPROFILE ?? os.homedir();
    return path.join(userProfile, 'Documents', 'BG3 Honor Saver', 'backups');
  }
  return path.join(appDataDir(), 'backups');
}

/**
 * Sprawdza, czy gra jest uruchomiona. Poza Windows nie mamy wiarygodnego
 * sposobu, więc zwracamy null („nie wiadomo”), a UI to komunikuje.
 */
export async function isGameRunning(): Promise<boolean | null> {
  if (!isWindows) return null;
  try {
    const { stdout } = await execAsync('tasklist /FO CSV /NH', { windowsHide: true });
    const haystack = stdout.toLowerCase();
    return GAME_PROCESSES.some((name) => haystack.includes(name));
  } catch {
    return null;
  }
}
