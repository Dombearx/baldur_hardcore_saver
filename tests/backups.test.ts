import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackupStore } from '../src/server/backups.js';
import { makeTempDir, writeFakeSave } from './helpers.js';

describe('BackupStore', () => {
  let storyRoot: string;
  let backupRoot: string;
  let store: BackupStore;

  beforeEach(async () => {
    storyRoot = await makeTempDir('bg3-saves-');
    backupRoot = await makeTempDir('bg3-backups-');
    store = new BackupStore(backupRoot);
    await store.load();
  });

  afterEach(async () => {
    await fs.rm(storyRoot, { recursive: true, force: true });
    await fs.rm(backupRoot, { recursive: true, force: true });
  });

  it('kopiuje wszystkie pliki zapisu i zapisuje metadane', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'stan-1' });
    const result = await store.capture(folder, { waitForStable: false, origin: 'manual' });

    expect(result.backup).not.toBeNull();
    const entry = result.backup!;
    expect(entry.slotId).toBe('Honour Mode');
    expect(entry.isHonour).toBe(true);
    expect(entry.files.sort()).toEqual(['Honour Mode.WebP', 'Honour Mode.lsv', 'meta.lsf']);
    expect(entry.screenshotFile).toBe('Honour Mode.WebP');

    const copied = await fs.readFile(path.join(store.entryDir(entry), 'Honour Mode.lsv'), 'utf8');
    expect(copied).toBe('stan-1');
  });

  it('pomija kopię, gdy zapis nie zmienił się od ostatniego razu', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'ten-sam' });
    const first = await store.capture(folder, { waitForStable: false });
    const second = await store.capture(folder, { waitForStable: false });

    expect(first.backup).not.toBeNull();
    expect(second.backup).toBeNull();
    expect(second.duplicateOf?.id).toBe(first.backup!.id);
    expect(store.list('Honour Mode')).toHaveLength(1);
  });

  it('robi nową kopię po zmianie zawartości zapisu', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'akt-1' });
    await store.capture(folder, { waitForStable: false });
    await writeFakeSave(storyRoot, 'Honour Mode', { content: 'akt-2' });
    const second = await store.capture(folder, { waitForStable: false });

    expect(second.backup).not.toBeNull();
    expect(store.list('Honour Mode')).toHaveLength(2);
  });

  it('przywraca kopię i zabezpiecza stan bieżący', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'wersja-bezpieczna' });
    const safe = await store.capture(folder, { waitForStable: false });
    await writeFakeSave(storyRoot, 'Honour Mode', { content: 'wersja-po-wipe' });

    const result = await store.restore(safe.backup!.id, storyRoot);

    const live = await fs.readFile(path.join(folder, 'Honour Mode.lsv'), 'utf8');
    expect(live).toBe('wersja-bezpieczna');
    expect(result.safetyBackup).not.toBeNull();
    expect(result.safetyBackup!.origin).toBe('pre-restore');

    // Kopia awaryjna trzyma stan sprzed podmiany.
    const safetyFile = path.join(
      store.entryDir(result.safetyBackup!),
      'Honour Mode.lsv',
    );
    expect(await fs.readFile(safetyFile, 'utf8')).toBe('wersja-po-wipe');
  });

  it('przywraca komplet plików, także gdy katalog gry został skasowany', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'stan' });
    const backup = await store.capture(folder, { waitForStable: false });
    await fs.rm(folder, { recursive: true, force: true });

    await store.restore(backup.backup!.id, storyRoot);

    const files = (await fs.readdir(folder)).sort();
    expect(files).toEqual(['Honour Mode.WebP', 'Honour Mode.lsv', 'meta.lsf']);
    // Katalogi robocze nie zostają po operacji.
    const leftovers = (await fs.readdir(storyRoot)).filter((name) => name.startsWith('.bg3'));
    expect(leftovers).toEqual([]);
  });

  it('nie kopiuje sidecara backup.json z powrotem do katalogu gry', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'stan' });
    const backup = await store.capture(folder, { waitForStable: false });
    await store.restore(backup.backup!.id, storyRoot);

    await expect(fs.stat(path.join(folder, 'backup.json'))).rejects.toThrow();
  });

  it('usuwa najstarsze kopie i chroni przypięte', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'v1' });
    const first = await store.capture(folder, { waitForStable: false });
    await store.update(first.backup!.id, { pinned: true });
    for (const version of ['v2', 'v3', 'v4']) {
      await writeFakeSave(storyRoot, 'Honour Mode', { content: version });
      await store.capture(folder, { waitForStable: false });
    }

    await store.prune('Honour Mode', 2);
    const remaining = store.list('Honour Mode');

    expect(remaining).toHaveLength(3);
    expect(remaining.some((entry) => entry.id === first.backup!.id)).toBe(true);
  });

  it('odbudowuje indeks po skasowaniu index.json', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'v1' });
    const created = await store.capture(folder, { waitForStable: false });
    await fs.rm(path.join(backupRoot, 'index.json'));

    const reopened = new BackupStore(backupRoot);
    await reopened.load();

    expect(reopened.list()).toHaveLength(1);
    expect(reopened.get(created.backup!.id)?.hash).toBe(created.backup!.hash);
  });

  it('usuwa z indeksu kopie skasowane ręcznie z dysku', async () => {
    const folder = await writeFakeSave(storyRoot, 'Honour Mode', { content: 'v1' });
    const created = await store.capture(folder, { waitForStable: false });
    await fs.rm(store.entryDir(created.backup!), { recursive: true, force: true });

    const reopened = new BackupStore(backupRoot);
    await reopened.load();

    expect(reopened.list()).toHaveLength(0);
  });

  it('odrzuca zapis bez pliku .lsv', async () => {
    const folder = path.join(storyRoot, 'Pusty');
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'meta.lsf'), 'dane');

    await expect(store.capture(folder, { waitForStable: false })).rejects.toThrow(/\.lsv/);
  });
});
