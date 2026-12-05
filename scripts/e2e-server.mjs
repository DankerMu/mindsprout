import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { deriveTestDatabaseTarget } from './test-database.mjs';

// Read before .env loads: only the starting process can switch live mode on (decision 0039).
const live = process.env.E2E_AI_LIVE === '1';
const ci = ![undefined, '', 'false'].includes(process.env.CI);
if (live && ci) {
  console.error(
    'E2E_AI_LIVE=1 is refused under CI: live acceptance runs locally only (decision 0039)',
  );
  process.exit(1);
}

if (existsSync('.env')) process.loadEnvFile('.env');
const target = deriveTestDatabaseTarget('app_e2e', process.env);

// Keep credentials out of Playwright's serialized config (decision 0026).
const child = spawn('pnpm', ['exec', 'next', 'dev', '--port', '3100'], {
  env: {
    ...process.env,
    // Without E2E_AI_LIVE=1, a real provider in the owner's .env would bill its key on every `pnpm e2e`.
    ...(live
      ? {}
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
