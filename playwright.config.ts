import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { deriveTestDatabaseTarget } from './scripts/test-database.mjs';

// Captured before .env loads: only the starting process can switch live mode on (decision 0039).
const liveMode = process.env.E2E_AI_LIVE ?? '';
const platformLive = liveMode === '1';
const userLive = liveMode === 'user';
const liveRequested = platformLive || userLive;
// The user spec's rehearsal flag must also come from the starting process. Pinning a present-empty
// provider keeps .env from marking a real run as a rehearsal or reaching the webServer (design D10).
const rehearsal = userLive && process.env.AI_PROVIDER === 'mock';
process.env.E2E_AI_LIVE = liveRequested ? liveMode : '';
if (userLive) {
  process.env.AI_PROVIDER = rehearsal ? 'mock' : '';
  process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
}
const PLATFORM_LIVE_SPEC = 'ai-live.spec.ts';
const USER_LIVE_SPEC = 'ai-live-user-provider.spec.ts';
const LIVE_SPEC = userLive ? USER_LIVE_SPEC : PLATFORM_LIVE_SPEC;

// Preparation runs in a separate process; direct Playwright runs need the same environment.
if (existsSync('.env')) process.loadEnvFile('.env');
deriveTestDatabaseTarget('app_e2e', process.env);

export default defineConfig({
  testDir: './e2e',
  // Each live mode collects only its own spec, so it never bills the key for any other spec.
  ...(liveRequested ? { testMatch: LIVE_SPEC } : {}),
  // A default run never collects either live spec or reports one as skipped to the CI zero-skip gate.
  testIgnore: liveRequested ? [] : [PLATFORM_LIVE_SPEC, USER_LIVE_SPEC],
  // User live has no admin journey; omitting its unrelated registration keeps spec preflight first.
  // Other modes run this after the reset and webServer readiness, before any test registers a user.
  ...(userLive ? {} : { globalSetup: './e2e/global-setup.ts' }),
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
    // Global setup must register the administrator regardless of the developer's environment.
    env: {
      NEXT_DIST_DIR: '.next-e2e',
      ADMIN_USERNAME: 'e2e-admin',
      ...(userLive ? { LOG_LEVEL: 'warn' } : {}),
    },
    timeout: 120_000,
  },
});
