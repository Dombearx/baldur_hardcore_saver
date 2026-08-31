import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import type { SaveSlot, StatusPayload } from '../shared/types.js';
import { BackupError } from './backups.js';
import { mergeConfig } from './config.js';
import type { AppContext } from './context.js';
import { log } from './logger.js';
import { detectProfiles, isGameRunning, isWindows } from './paths.js';
import { scanSaveSlots } from './saves.js';

/** Odrzuca identyfikatory, które mogłyby wyjść poza katalog zapisów. */
function assertSafeSegment(value: string): string {
  if (!value || value !== path.basename(value) || value === '.' || value === '..') {
    throw new BackupError('Nieprawidlowy identyfikator', 400);
  }
  return value;
}

async function collectSlots(context: AppContext): Promise<SaveSlot[]> {
  const { savegamesPath } = context.config;
  if (!savegamesPath) return [];
  const slots = await scanSaveSlots(savegamesPath);
  return slots.map((slot) => ({
    ...slot,
    tracked: context.watcher.shouldTrack(slot.id, slot.isHonour),
    backupCount: context.store.countForSlot(slot.id),
  }));
}

export function createApi(context: AppContext): express.Router {
  const api = express.Router();
  api.use(express.json({ limit: '256kb' }));

  const wrap =
    (handler: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      handler(req, res).catch(next);
    };

  api.get(
    '/status',
    wrap(async (_req, res) => {
      const config = context.config;
      let savegamesPathExists = false;
      if (config.savegamesPath) {
        savegamesPathExists = await fs
          .stat(config.savegamesPath)
          .then((stat) => stat.isDirectory())
          .catch(() => false);
      }
      const payload: StatusPayload = {
        platform: process.platform,
        isWindows,
        watching: context.watcher.watching,
        gameRunning: await isGameRunning(),
        config,
        savegamesPathExists,
        detectedProfiles: await detectProfiles(),
        backupUsageBytes: await context.store.usageBytes(),
        backupCount: context.store.list().length,
        lastEventAt: context.lastEventAt,
        lastError: context.lastError,
      };
      res.json(payload);
    }),
  );

  api.get(
    '/slots',
    wrap(async (_req, res) => {
      res.json(await collectSlots(context));
    }),
  );

  api.get(
    '/slots/:slotId/screenshot',
    wrap(async (req, res) => {
      const slotId = assertSafeSegment(req.params.slotId ?? '');
      const savegamesPath = context.config.savegamesPath;
      if (!savegamesPath) throw new BackupError('Nie ustawiono katalogu zapisow', 409);
      const slots = await scanSaveSlots(savegamesPath);
      const slot = slots.find((item) => item.id === slotId);
      if (!slot?.screenshotFile) throw new BackupError('Brak zrzutu ekranu', 404);
      res.sendFile(path.join(slot.folderPath, slot.screenshotFile));
    }),
  );

  api.post(
    '/slots/:slotId/capture',
    wrap(async (req, res) => {
      const slotId = assertSafeSegment(req.params.slotId ?? '');
      const savegamesPath = context.config.savegamesPath;
      if (!savegamesPath) throw new BackupError('Nie ustawiono katalogu zapisow', 409);
      const result = await context.store.capture(path.join(savegamesPath, slotId), {
        origin: 'manual',
        waitForStable: false,
        allowDuplicate: req.body?.force === true,
      });
      if (result.backup) await context.store.prune(slotId, context.config.maxBackupsPerSlot);
      res.json(result);
    }),
  );

  api.get(
    '/backups',
    wrap(async (req, res) => {
      const slotId = typeof req.query.slotId === 'string' ? req.query.slotId : undefined;
      res.json(context.store.list(slotId));
    }),
  );

  api.get(
    '/backups/:id/screenshot',
    wrap(async (req, res) => {
      const id = assertSafeSegment(req.params.id ?? '');
      const entry = context.store.get(id);
      if (!entry?.screenshotFile) throw new BackupError('Brak zrzutu ekranu', 404);
      res.sendFile(path.join(context.store.entryDir(entry), entry.screenshotFile));
    }),
  );

  api.post(
    '/backups/:id/restore',
    wrap(async (req, res) => {
      const id = assertSafeSegment(req.params.id ?? '');
      const entry = context.store.get(id);
      if (!entry) throw new BackupError('Nie ma takiej kopii', 404);
      const force = req.body?.force === true;
      const running = await isGameRunning();
      if (running && !force) {
        throw new BackupError(
          'Baldur’s Gate 3 jest uruchomiony. Zamknij gre przed wczytaniem kopii ' +
            '(gra trzyma zapis w pamieci i nadpisze podmieniony plik).',
          409,
        );
      }
      // Podmiana plików sama wygeneruje zdarzenia FS - wyciszamy slot,
      // zeby nie robic kopii wlasnej operacji.
      context.watcher.mute(entry.slotId, 15_000);
      const savegamesPath = context.config.savegamesPath ?? '';
      const result = await context.store.restore(id, savegamesPath, {
        backupCurrent: context.config.backupBeforeRestore,
      });
      res.json(result);
    }),
  );

  api.patch(
    '/backups/:id',
    wrap(async (req, res) => {
      const id = assertSafeSegment(req.params.id ?? '');
      const patch: { note?: string; pinned?: boolean } = {};
      if (typeof req.body?.note === 'string') patch.note = req.body.note;
      if (typeof req.body?.pinned === 'boolean') patch.pinned = req.body.pinned;
      res.json(await context.store.update(id, patch));
    }),
  );

  api.delete(
    '/backups/:id',
    wrap(async (req, res) => {
      const id = assertSafeSegment(req.params.id ?? '');
      await context.store.remove(id);
      res.json({ ok: true });
    }),
  );

  api.get('/config', (_req, res) => {
    res.json(context.config);
  });

  api.put(
    '/config',
    wrap(async (req, res) => {
      const next = mergeConfig(context.config, req.body);
      res.json(await context.updateConfig(next));
    }),
  );

  api.post(
    '/watch',
    wrap(async (req, res) => {
      const enabled = req.body?.enabled !== false;
      if (enabled) {
        if (!context.config.savegamesPath) {
          throw new BackupError('Najpierw wskaz katalog zapisow gry', 409);
        }
        await context.watcher.start();
      } else {
        await context.watcher.stop();
      }
      res.json({ watching: context.watcher.watching });
    }),
  );

  api.get('/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(': polaczono\n\n');
    const unsubscribe = context.subscribe((event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  api.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = error instanceof BackupError ? error.status : 500;
    const message = error instanceof Error ? error.message : 'Nieznany blad';
    if (status >= 500) log.error(error);
    res.status(status).json({ error: message });
  });

  return api;
}

export { collectSlots };
