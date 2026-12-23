import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * End-to-end tests (docs/12 section 3) run the real API over an in-process database seeded with
 * the small synthetic profile, and the web app through Vite with the API proxied.
 */
// The run's scratch folder (the API's dataset, documents and drop folders), unless PB_E2E_DIR
// names one, which is the caller's to keep. Playwright reads this file in the runner and again in
// each worker it starts, and each makes a folder; the servers, and the journeys through metadata,
// use the runner's. Each process removes the one it made when it exits, the runner after it has
// stopped the servers.
const givenScratch = process.env.PB_E2E_DIR;
const scratch = givenScratch ?? mkdtempSync(join(tmpdir(), 'pb-e2e-'));
if (givenScratch === undefined)
  process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
// Overridable so several checkouts (agent worktrees) can run the journeys side by side.
const apiPort = Number(process.env.PB_E2E_API_PORT ?? 3101);
const webPort = Number(process.env.PB_E2E_WEB_PORT ?? 5174);

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // An assertion waits 5 seconds by default. On a shared machine (several agents, each with its
  // own servers) a full page load through the Vite dev server can take longer than that, and a
  // journey then fails on the first assertion after a page.goto with nothing wrong in the app.
  // Outside CI an assertion waits up to 15 seconds; what it asserts is unchanged, and one that
  // holds returns at once. CI runs one suite on a runner of its own and keeps the default.
  expect: { timeout: process.env.CI ? 5_000 : 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    // The pages tell days and times where their reader is, and the journeys read them in UTC.
    timezoneId: 'UTC',
    trace: 'retain-on-failure',
    ...(process.env.PW_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } }
      : {}),
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Both servers bind IPv4 loopback explicitly: Playwright polls 127.0.0.1, and on hosts where
  // localhost resolves to ::1 first (GitHub runners) a server bound to "localhost" never answers.
  // In CI their stdout is kept so a start-up problem shows in the job log.
  webServer: [
    {
      command: `node scripts/e2e-api.mjs`,
      url: `http://127.0.0.1:${apiPort}/health/live`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: process.env.CI ? 'pipe' : 'ignore',
      env: { PB_E2E_DIR: scratch, PORT: String(apiPort) },
    },
    {
      command: `pnpm exec vite --host 127.0.0.1 --port ${webPort} --strictPort`,
      url: `http://127.0.0.1:${webPort}`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: process.env.CI ? 'pipe' : 'ignore',
      env: { PB_API_URL: `http://127.0.0.1:${apiPort}` },
    },
  ],
  metadata: { scratch },
});
