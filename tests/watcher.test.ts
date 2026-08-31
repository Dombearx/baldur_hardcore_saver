import fs from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackupStore } from '../src/server/backups.js';
import { SaveWatcher } from '../src/server/watcher.js';
import type { AppConfig } from '../src/shared/types.js';
import { makeTempDir, waitFor, writeFakeSave } from './helpers.js';

describe('SaveWatcher', () => {
  let storyRoot: string;
  let backupRoot: string;
  let store: BackupStore;
  let watcher: SaveWatcher;
  let config: AppConfig;

  beforeEach(async () => {
    storyRoot = await makeTempDir('bg3-saves-');
    backupRoot = await makeTempDir('bg3-backups-');
    store = new BackupStore(backupRoot);
    await store.load();
    config = {
      savegamesPath: storyRoot,
      backupRoot,
      watchMode: 'all',
      trackedSlots: [],
      maxBackupsPerSlot: 5,
      autoWatch: false,
      backupBeforeRestore: true,
    };
    watcher = new SaveWatcher({ store, getConfig: () => config });
    watcher.debounceMs = 150;
  });

  afterEach(async () => {
    await watcher.stop();
    await fs.rm(storyRoot, { recursive: true, force: true });
    await fs.rm(backupRoot, { recursive: true, force: true });
  });

  it('tworzy kopię po nadpisaniu zapisu przez grę', async () => {
    await writeFakeSave(storyRoot, 'Honour Mode', { content: 'akt-1' });
    await watcher.start();

    await writeFakeSave(storyRoot, 'Honour Mode', { content: 'akt-2' });
    await waitFor(() => store.list('Honour Mode').length === 1, 15_000);

    expect(store.list('Honour Mode')[0]?.origin).toBe('auto');
  });

  it('nie kopiuje zapisów spoza trybu Honour, gdy tryb obserwacji to honour', async () => {
    config = { ...config, watchMode: 'honour' };
    await writeFakeSave(storyRoot, 'Quicksave_1', { meta: 'LSFM Balanced', content: 'v1' });
    await watcher.start();

    await writeFakeSave(storyRoot, 'Quicksave_1', { meta: 'LSFM Balanced', content: 'v2' });
    await watcher.captureSlot('Quicksave_1');

    expect(store.list('Quicksave_1')).toHaveLength(0);
  });

  it('kopiuje zapis wskazany ręcznie mimo trybu honour', async () => {
    config = { ...config, watchMode: 'honour', trackedSlots: ['Quicksave_1'] };
    await writeFakeSave(storyRoot, 'Quicksave_1', { meta: 'LSFM Balanced', content: 'v1' });

    await watcher.captureSlot('Quicksave_1');

    expect(store.list('Quicksave_1')).toHaveLength(1);
  });

  it('nie robi kopii slotu wyciszonego na czas przywracania', async () => {
    await writeFakeSave(storyRoot, 'Honour Mode', { content: 'v1' });
    watcher.mute('Honour Mode', 5_000);

    await watcher.captureSlot('Honour Mode');

    expect(store.list('Honour Mode')).toHaveLength(0);
  });

  it('utrzymuje limit kopii na slot', async () => {
    config = { ...config, maxBackupsPerSlot: 2 };
    for (const version of ['v1', 'v2', 'v3']) {
      await writeFakeSave(storyRoot, 'Honour Mode', { content: version });
      await watcher.captureSlot('Honour Mode');
    }

    expect(store.list('Honour Mode')).toHaveLength(2);
  });

  it('robi kopie stanu zastanego przy starcie', async () => {
    await writeFakeSave(storyRoot, 'Honour Mode', { content: 'v1' });
    await writeFakeSave(storyRoot, 'Quicksave_1', { meta: 'LSFM Balanced', content: 'v1' });
    config = { ...config, watchMode: 'honour' };

    await watcher.captureExisting([
      {
        id: 'Honour Mode',
        name: 'Honour Mode',
        folderPath: `${storyRoot}/Honour Mode`,
        lsvFile: 'Honour Mode.lsv',
        screenshotFile: 'Honour Mode.WebP',
        hasMeta: true,
        sizeBytes: 10,
        savedAt: Date.now(),
        isHonour: true,
        tracked: true,
        backupCount: 0,
      },
      {
        id: 'Quicksave_1',
        name: 'Quicksave_1',
        folderPath: `${storyRoot}/Quicksave_1`,
        lsvFile: 'Quicksave_1.lsv',
        screenshotFile: null,
        hasMeta: true,
        sizeBytes: 10,
        savedAt: Date.now(),
        isHonour: false,
        tracked: false,
        backupCount: 0,
      },
    ]);

    expect(store.list('Honour Mode')).toHaveLength(1);
    expect(store.list('Quicksave_1')).toHaveLength(0);
  });
});
