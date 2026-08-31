import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SaveSlot } from '../shared/types.js';

const SCREENSHOT_EXTENSIONS = ['.webp', '.png', '.jpg', '.jpeg'];
const HONOUR_PATTERN = /honou?r|hardcore/i;
/** meta.lsf to kilka–kilkanaście kB; większy plik na pewno nie jest metadanymi. */
const META_SCAN_LIMIT = 2 * 1024 * 1024;

export interface SaveFolderContents {
  folderPath: string;
  id: string;
  files: string[];
  lsvFile: string | null;
  screenshotFile: string | null;
  metaFile: string | null;
  sizeBytes: number;
  /** mtime pliku .lsv (albo najnowszego pliku, gdy .lsv brak). */
  savedAt: number;
}

/** Czyta zawartość pojedynczego katalogu zapisu. Zwraca null, gdy to nie jest zapis. */
export async function readSaveFolder(folderPath: string): Promise<SaveFolderContents | null> {
  let entries;
  try {
    entries = await fs.readdir(folderPath, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  if (files.length === 0) return null;

  const lsvFile = files.find((file) => file.toLowerCase().endsWith('.lsv')) ?? null;
  const screenshotFile =
    files.find((file) => SCREENSHOT_EXTENSIONS.includes(path.extname(file).toLowerCase())) ?? null;
  const metaFile = files.find((file) => file.toLowerCase() === 'meta.lsf') ?? null;

  let sizeBytes = 0;
  let newestMtime = 0;
  let lsvMtime = 0;
  for (const file of files) {
    try {
      const stat = await fs.stat(path.join(folderPath, file));
      sizeBytes += stat.size;
      newestMtime = Math.max(newestMtime, stat.mtimeMs);
      if (file === lsvFile) lsvMtime = stat.mtimeMs;
    } catch {
      // Plik mógł zniknąć w trakcie skanowania – pomijamy.
    }
  }

  return {
    folderPath,
    id: path.basename(folderPath),
    files,
    lsvFile,
    screenshotFile,
    metaFile,
    sizeBytes,
    savedAt: lsvMtime || newestMtime,
  };
}

/**
 * Heurystyka rozpoznania trybu Honour. Format meta.lsf jest binarny i zamknięty,
 * więc zamiast pełnego parsera przeszukujemy tablicę stringów pod kątem nazwy trybu,
 * a w ostateczności opieramy się na nazwie zapisu (gra domyślnie nazywa je „Honour Mode”).
 */
export async function detectHonourMode(folder: SaveFolderContents): Promise<boolean> {
  if (HONOUR_PATTERN.test(folder.id)) return true;
  if (folder.lsvFile && HONOUR_PATTERN.test(folder.lsvFile)) return true;
  if (!folder.metaFile) return false;
  try {
    const metaPath = path.join(folder.folderPath, folder.metaFile);
    const stat = await fs.stat(metaPath);
    if (stat.size > META_SCAN_LIMIT) return false;
    const buffer = await fs.readFile(metaPath);
    if (HONOUR_PATTERN.test(buffer.toString('latin1'))) return true;
    return HONOUR_PATTERN.test(buffer.toString('utf16le'));
  } catch {
    return false;
  }
}

/** Nazwa zapisu pokazywana w UI – katalog gry bywa poprzedzony identyfikatorem kampanii. */
export function displayName(slotId: string): string {
  const trimmed = slotId.replace(/^[0-9a-f]{8,}-?/i, '').trim();
  return trimmed.length > 0 ? trimmed : slotId;
}

/** Skanuje katalog Savegames/Story i zwraca wszystkie znalezione zapisy. */
export async function scanSaveSlots(savegamesPath: string): Promise<SaveSlot[]> {
  let entries;
  try {
    entries = await fs.readdir(savegamesPath, { withFileTypes: true });
  } catch {
    return [];
  }
  const slots: SaveSlot[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const folder = await readSaveFolder(path.join(savegamesPath, entry.name));
    if (!folder || !folder.lsvFile) continue;
    slots.push({
      id: folder.id,
      name: displayName(folder.id),
      folderPath: folder.folderPath,
      lsvFile: folder.lsvFile,
      screenshotFile: folder.screenshotFile,
      hasMeta: folder.metaFile !== null,
      sizeBytes: folder.sizeBytes,
      savedAt: folder.savedAt,
      isHonour: await detectHonourMode(folder),
      tracked: false,
      backupCount: 0,
    });
  }
  return slots.sort((a, b) => b.savedAt - a.savedAt);
}

export async function hashFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve());
  });
  return hash.digest('hex');
}

interface StabilityOptions {
  /** Przez ile ms rozmiar i mtime muszą być niezmienne. */
  stableMs?: number;
  /** Po jakim czasie rezygnujemy z czekania. */
  timeoutMs?: number;
  pollMs?: number;
}

/**
 * Czeka, aż plik przestanie rosnąć. Gra zapisuje .lsv (dziesiątki MB) przez kilka
 * sekund i emituje wiele zdarzeń FS – kopiowanie w trakcie dałoby uszkodzony plik.
 */
export async function waitForStableFile(
  filePath: string,
  options: StabilityOptions = {},
): Promise<boolean> {
  const stableMs = options.stableMs ?? 1500;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const pollMs = options.pollMs ?? 250;
  const deadline = Date.now() + timeoutMs;
  let lastSize = -1;
  let lastMtime = -1;
  let stableSince = 0;

  while (Date.now() < deadline) {
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch {
      return false;
    }
    if (stat.size === lastSize && stat.mtimeMs === lastMtime) {
      if (stableSince === 0) stableSince = Date.now();
      if (Date.now() - stableSince >= stableMs) return true;
    } else {
      lastSize = stat.size;
      lastMtime = stat.mtimeMs;
      stableSince = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return false;
}
