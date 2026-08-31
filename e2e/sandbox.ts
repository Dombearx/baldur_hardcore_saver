import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFakeSave } from '../tests/helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const tmpRoot = path.join(here, '.tmp');
export const storyRoot = path.join(tmpRoot, 'saves');
export const backupRoot = path.join(tmpRoot, 'backups');
export const dataDir = path.join(tmpRoot, 'data');

/**
 * Buduje piaskownice dla testow UI: katalog "zapisow gry" z jednym zapisem
 * Honour Mode i jednym zwyklym oraz gotowa konfiguracje serwera.
 * Uruchamiane przed startem serwera (patrz playwright.config.ts).
 */
export async function prepareSandbox(): Promise<void> {
  await fs.rm(tmpRoot, { recursive: true, force: true });
  await fs.mkdir(storyRoot, { recursive: true });
  await fs.mkdir(backupRoot, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  await writeFakeSave(storyRoot, 'Honour Mode', { content: 'stan-poczatkowy' });
  await writeFakeSave(storyRoot, 'Quicksave_1', { content: 'quick', meta: 'LSFM Balanced' });

  await fs.writeFile(
    path.join(dataDir, 'config.json'),
    JSON.stringify(
      {
        savegamesPath: storyRoot,
        backupRoot,
        watchMode: 'honour',
        trackedSlots: [],
        maxBackupsPerSlot: 10,
        autoWatch: true,
        backupBeforeRestore: true,
      },
      null,
      2,
    ),
  );
}
