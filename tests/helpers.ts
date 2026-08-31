import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Prawdziwy plik WebP 32x18 (wygenerowany w Chromium) – testy sprawdzają, że obraz się renderuje. */
const WEBP_BYTES = Buffer.from(
  [
    'UklGRkICAABXRUJQVlA4WAoAAAAgAAAAHwAAEQAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEA',
    'AAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRi',
    'WFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAA',
    'ADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABi',
    'mQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKn',
    'AAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMA',
    'LgAgADIAMAAxADZWUDggVAAAANADAJ0BKiAAEgA+bSqSRaQioZgMBgBABsSgC7ABDwwHIiQ4wYepcAD++Umms2g1Ifr1',
    '7r++pkO6T9UB9Bsbp1R2y1LA3CWMkzprwjWyOqXXr6OAAA==',
  ].join(''),
  'base64',
);

export async function makeTempDir(prefix = 'bg3-test-'): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

export interface FakeSaveOptions {
  /** Zawartość pliku .lsv – zmiana treści symuluje nowy zapis w grze. */
  content?: string;
  screenshot?: boolean;
  meta?: string;
  /** Czas modyfikacji pliku .lsv (ms). */
  mtime?: number;
}

/**
 * Tworzy katalog udający zapis BG3: <root>/<name>/{<name>.lsv, <name>.WebP, meta.lsf}.
 * Zwraca ścieżkę katalogu zapisu.
 */
export async function writeFakeSave(
  storyRoot: string,
  name: string,
  options: FakeSaveOptions = {},
): Promise<string> {
  const folder = path.join(storyRoot, name);
  await fs.mkdir(folder, { recursive: true });
  const lsv = path.join(folder, `${name}.lsv`);
  await fs.writeFile(lsv, options.content ?? `zapis-${name}`);
  if (options.screenshot !== false) {
    await fs.writeFile(path.join(folder, `${name}.WebP`), WEBP_BYTES);
  }
  await fs.writeFile(path.join(folder, 'meta.lsf'), options.meta ?? 'LSFM dane');
  if (options.mtime) {
    const when = new Date(options.mtime);
    await fs.utimes(lsv, when, when);
  }
  return folder;
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Czeka, aż warunek stanie się prawdziwy albo minie limit czasu. */
export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 10_000,
  stepMs = 100,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await wait(stepMs);
  }
  throw new Error('Przekroczono czas oczekiwania na warunek');
}
