import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BackupEntry, SaveSlot, StatusPayload } from '../src/shared/types.js';
import { makeTempDir, writeFakeSave } from './helpers.js';

let storyRoot: string;
let backupRoot: string;
let dataDir: string;
let baseUrl: string;
let close: () => Promise<void>;

async function get<T>(pathname: string): Promise<T> {
  const response = await fetch(`${baseUrl}${pathname}`);
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return (await response.json()) as T;
}

async function post(pathname: string, body: unknown = {}): Promise<Response> {
  return fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  storyRoot = await makeTempDir('bg3-api-saves-');
  backupRoot = await makeTempDir('bg3-api-backups-');
  dataDir = await makeTempDir('bg3-api-data-');
  process.env.BG3_DATA_DIR = dataDir;
  await fs.writeFile(
    path.join(dataDir, 'config.json'),
    JSON.stringify({
      savegamesPath: storyRoot,
      backupRoot,
      watchMode: 'honour',
      trackedSlots: [],
      maxBackupsPerSlot: 10,
      autoWatch: false,
      backupBeforeRestore: true,
    }),
  );

  await writeFakeSave(storyRoot, 'Honour Mode', { content: 'stan-poczatkowy' });

  const { startServer } = await import('../src/server/index.js');
  const started = await startServer(0);
  baseUrl = started.url;
  close = started.close;
});

afterAll(async () => {
  await close?.();
  await fs.rm(storyRoot, { recursive: true, force: true });
  await fs.rm(backupRoot, { recursive: true, force: true });
  await fs.rm(dataDir, { recursive: true, force: true });
  delete process.env.BG3_DATA_DIR;
});

describe('API', () => {
  it('zwraca status z konfiguracją', async () => {
    const status = await get<StatusPayload>('/api/status');

    expect(status.config.savegamesPath).toBe(storyRoot);
    expect(status.savegamesPathExists).toBe(true);
    expect(status.watching).toBe(false);
  });

  it('listuje zapisy znalezione w katalogu gry', async () => {
    const slots = await get<SaveSlot[]>('/api/slots');

    expect(slots).toHaveLength(1);
    expect(slots[0]?.id).toBe('Honour Mode');
    expect(slots[0]?.isHonour).toBe(true);
    expect(slots[0]?.tracked).toBe(true);
  });

  it('serwuje zrzut ekranu bieżącego zapisu', async () => {
    const response = await fetch(`${baseUrl}/api/slots/Honour%20Mode/screenshot`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('image/webp');
  });

  it('tworzy kopię na żądanie i pomija duplikat', async () => {
    const first = await (await post('/api/slots/Honour Mode/capture')).json();
    const second = await (await post('/api/slots/Honour Mode/capture')).json();

    expect(first.backup).not.toBeNull();
    expect(second.backup).toBeNull();
    expect(second.duplicateOf.id).toBe(first.backup.id);
  });

  it('odrzuca identyfikatory wychodzące poza katalog zapisów', async () => {
    const response = await post('/api/slots/..%2F..%2Fetc/capture');

    expect(response.status).toBe(400);
  });

  it('przywraca wybraną kopię do katalogu gry', async () => {
    const backups = await get<BackupEntry[]>('/api/backups');
    const target = backups[0]!;
    await writeFakeSave(storyRoot, 'Honour Mode', { content: 'stan-po-porazce' });

    const response = await post(`/api/backups/${target.id}/restore`);
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.restored.id).toBe(target.id);
    expect(result.safetyBackup).not.toBeNull();
    const live = await fs.readFile(path.join(storyRoot, 'Honour Mode', 'Honour Mode.lsv'), 'utf8');
    expect(live).toBe('stan-poczatkowy');
  });

  it('pozwala dopisać notatkę i przypiąć kopię', async () => {
    const backups = await get<BackupEntry[]>('/api/backups');
    const target = backups[0]!;

    const response = await fetch(`${baseUrl}/api/backups/${target.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'przed Ketheric', pinned: true }),
    });
    const updated = (await response.json()) as BackupEntry;

    expect(updated.note).toBe('przed Ketheric');
    expect(updated.pinned).toBe(true);
  });

  it('włącza i wyłącza obserwowanie zapisów', async () => {
    const enabled = await (await post('/api/watch', { enabled: true })).json();
    expect(enabled.watching).toBe(true);

    const disabled = await (await post('/api/watch', { enabled: false })).json();
    expect(disabled.watching).toBe(false);
  });

  it('zwraca 404 dla nieistniejącej kopii', async () => {
    const response = await post('/api/backups/nie-ma-takiej/restore');

    expect(response.status).toBe(404);
  });
});
