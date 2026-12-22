// scripts/deploy/env-check.ts: the environment check of design D2. It runs loadEnv of
// src/shared/env.ts on its own environment; for an invalid one it prints one line with the names of
// the invalid fields, never a value or the error's message, and exits 1. env-check-build.sh compiles it.
import { EnvConfigError, loadEnv } from '../../src/shared/env';

try {
  loadEnv(process.env);
} catch (error) {
  if (!(error instanceof EnvConfigError)) throw error;
  console.error(`invalid environment: ${error.fields.join(' ')}`);
  process.exitCode = 1;
}
