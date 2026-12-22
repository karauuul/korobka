import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// e2e (spec 3.12): прод-сервер на окремому порту віддає свіжий dist (npm run e2e спершу збирає).
const PORT = process.env.E2E_PORT ?? '3199';
// Окрема тимчасова БД на кожен запуск; воркери читають конфіг знову, тож шлях один через env
const DATA_DIR = (process.env.E2E_DATA ??= mkdtempSync(join(tmpdir(), 'korobka-e2e-')));

export default defineConfig({
  testDir: 'test/e2e',
  // тести незалежні: кожен зі своїм контекстом, IP (support.ts net) і здебільшого своїм сервером
  fullyParallel: true,
  // E2E_ACTION=10000: межа на одну дію, щоб завислий крок назвав себе, а не весь тест вийшов за час (0: без межі)
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', actionTimeout: Number(process.env.E2E_ACTION ?? 0) },
  webServer: { command: 'node src/server/main.ts', env: { PORT, DATA_DIR }, url: `http://localhost:${PORT}/healthz` },
});
