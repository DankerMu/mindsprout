import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { deriveTestDatabaseTarget } from './test-database.mjs';

// Capture live mode and the user-mode provider before .env loads; only the starting process can opt in.
const liveMode = process.env.E2E_AI_LIVE ?? '';
const startingProvider = process.env.AI_PROVIDER;
const live = liveMode === '1' || liveMode === 'user';
const ci = ![undefined, '', 'false'].includes(process.env.CI);
if (liveMode && ci) {
  console.error(
    `E2E_AI_LIVE=${liveMode} is refused under CI: live acceptance runs locally only (decision 0039)`,
  );
  process.exit(1);
}

if (existsSync('.env')) process.loadEnvFile('.env');
const target = deriveTestDatabaseTarget('app_e2e', process.env);

// Keep credentials out of Playwright's serialized config (decision 0026).
const child = spawn('pnpm', ['exec', 'next', 'dev', '--port', '3100'], {
  env: {
    ...process.env,
    // Outside live modes, a real provider in the owner's .env would bill its key on every `pnpm e2e`.
    ...(live
      ? {
          ...(liveMode === 'user' ? { AI_PROVIDER: startingProvider ?? '' } : {}),
          PROVIDER_KEY_ENCRYPTION_SECRET: randomBytes(32).toString('base64'),
        }
      : {
          AI_PROVIDER: 'mock',
          PROVIDER_KEY_ENCRYPTION_SECRET: Buffer.alloc(32).toString('base64'),
        }),
    DATABASE_URL: target.databaseUrl,
    MIGRATION_DATABASE_URL: target.migrationDatabaseUrl,
  },
  stdio: 'inherit',
});
child.once('error', () => {
  console.error('E2E server failed to start');
  process.exitCode = 1;
});
child.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
