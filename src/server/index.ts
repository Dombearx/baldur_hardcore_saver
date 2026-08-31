import { spawn } from 'node:child_process';
import type { Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { collectSlots, createApi } from './api.js';
import { AppContext } from './context.js';
import { log } from './logger.js';
import { isWindows } from './paths.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** dist/server/index.js -> dist/web */
const webRoot = path.resolve(here, '..', 'web');

export interface StartedServer {
  server: Server;
  context: AppContext;
  url: string;
  close: () => Promise<void>;
}

export async function startServer(port = Number(process.env.BG3_PORT ?? 4785)): Promise<StartedServer> {
  const context = await AppContext.create();
  const app = express();

  app.use('/api', createApi(context));
  app.use(express.static(webRoot));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(webRoot, 'index.html'), (error) => {
      if (error) res.status(404).send('Interfejs nie zostal zbudowany. Uruchom: npm run build');
    });
  });

  const server = await new Promise<Server>((resolve, reject) => {
    const created = app.listen(port, '127.0.0.1', () => resolve(created));
    created.on('error', reject);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const url = `http://127.0.0.1:${actualPort}`;

  if (context.config.autoWatch && context.config.savegamesPath) {
    try {
      await context.watcher.start();
      const slots = await collectSlots(context);
      await context.watcher.captureExisting(slots);
    } catch (error) {
      context.lastError = error instanceof Error ? error.message : String(error);
      log.warn('Nie udalo sie wystartowac obserwatora zapisow:', error);
    }
  }

  return {
    server,
    context,
    url,
    close: async () => {
      await context.watcher.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/** Otwiera UI w domyślnej przeglądarce użytkownika. */
function openBrowser(url: string): void {
  if (process.env.BG3_NO_OPEN === '1') return;
  try {
    if (isWindows) {
      spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // brak przeglądarki nie jest błędem krytycznym - użytkownik ma adres w konsoli
  }
}

const entry = process.argv[1];
const invokedDirectly = entry !== undefined && import.meta.url === pathToFileURL(entry).href;

if (invokedDirectly) {
  startServer()
    .then(({ url, context }) => {
      log.info('BG3 Honor Saver dziala pod adresem', url);
      log.info('Katalog zapisow:', context.config.savegamesPath ?? '(nie ustawiony)');
      log.info('Katalog kopii:  ', context.config.backupRoot);
      log.info('Zatrzymanie: Ctrl+C');
      openBrowser(url);
    })
    .catch((error) => {
      log.error('Nie udalo sie uruchomic serwera:', error);
      process.exitCode = 1;
    });
}
