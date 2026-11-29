import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { deriveTestDatabaseTarget } from './scripts/test-database.mjs';

// Captured before .env loads: only the starting process can switch live mode on (decision 0039).
const liveRequested = process.env.E2E_AI_LIVE === '1';

// Preparation runs in a separate process; direct Playwright runs need the same environment.
if (existsSync('.env')) process.loadEnvFile('.env');
deriveTestDatabaseTarget('app_e2e', process.env);

export default defineConfig({
  testDir: './e2e',
  // Runs after the reset and webServer readiness, before any test registers a user.
  globalSetup: './e2e/global-setup.ts',
  timeout: 30_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3100',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // A position assertion sampled during the 200 ms layout transition would read a mid-flight
    // box and flake; e2e/canvas-motion.spec.ts opts back in to motion (design D10).
    reducedMotion: 'reduce',
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } }
      : {}),
  },
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: 'http://localhost:3100/api/healthz',
    // E2E must own its server, database and build lock (decision 0026).
    reuseExistingServer: false,
    env: {
      NEXT_DIST_DIR: '.next-e2e',
      // Overwrites a value loaded from .env above, so an E2E_AI_LIVE=1 line there cannot turn a plain
      // `pnpm e2e` live and bill a real key.
      E2E_AI_LIVE: liveRequested ? '1' : '',
    },
    timeout: 120_000,
  },
});
