import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmpRoot = path.join(here, 'e2e', '.tmp');
const port = 4799;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // Pozwala wskazać przeglądarkę zainstalowaną poza Playwrightem (np. w kontenerze CI).
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  },
  webServer: {
    command: 'npm run build && npx tsx e2e/prepare.ts && node dist/server/index.js',
    url: `http://127.0.0.1:${port}/api/status`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      BG3_PORT: String(port),
      BG3_NO_OPEN: '1',
      BG3_DATA_DIR: path.join(tmpRoot, 'data'),
    },
  },
});
