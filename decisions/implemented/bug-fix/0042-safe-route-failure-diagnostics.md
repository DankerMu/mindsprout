---
id: 0042
title: Log a safe, allow-listed cause for API route failures
kind: bug-fix
status: implemented
date: 2026-11-29
---

# Log a safe, allow-listed cause for API route failures

## Problem

During the #315 live acceptance, `POST /api/auth/register` returned 500, and the server log held only `{"event":"account.register.failed"}`. The cause was a missing provider key (#363). `loadEnv` already names the invalid variable without its value, but every API route catch dropped the error to keep secrets out of the log. Every account route runs the full `loadEnv`, so one AI misconfiguration made them all fail. `/api/healthz` does not read the env, so it still reported `ok`. Nothing pointed at the cause.

## Decision

1. **A typed env error.** `loadEnv` throws `EnvConfigError` (`src/shared/env.ts`), with `name: 'EnvConfigError'` and `fields: readonly string[]`. `fields` holds the issue paths joined with `.`, deduplicated and in issue order. They are always schema keys, never values. The message text is unchanged.
2. **One diagnostic helper.** `logFailure(event, error, level = 'error')` (`src/shared/failure-log.ts`) is the only failure log in API route catches. It writes one entry, at `error` level unless the caller passes `warn` for a failure the request recovers from (a chat turn that cannot be stored once its stream is open, #574), with exactly these keys:

   | Key         | Value                                                  | When                  |
   | ----------- | ------------------------------------------------------ | --------------------- |
   | `event`     | the route's existing event name, e.g. `map.put.failed` | always                |
   | `errorName` | `error.name` for an `Error`, otherwise `typeof error`  | always                |
   | `envFields` | `EnvConfigError.fields`, the invalid variable names    | `EnvConfigError` only |

   The message, stack, cause chain, other error properties, request data and env values are never logged. The helper lives in `src/shared/` because `src/instrumentation.ts` may not import `src/app/**`. All 11 unexpected-failure catches under `src/app/api/` call it.

3. **Startup diagnosis, log-only.** `register()` in `src/instrumentation.ts` registers OpenTelemetry first, synchronously. Then, on the Node.js runtime only, it dynamically imports `@/shared/env` and `@/shared/failure-log` and runs `loadEnv(process.env)`. An invalid env logs `{ event: 'env.invalid', errorName: 'EnvConfigError', envFields }`, and boot continues. If the logger cannot be built at module load (pino throws on an invalid `LOG_LEVEL`), the import failure is swallowed: no `env.invalid` line is written, and boot continues as before.
4. **No decoupling, for now.** Account routes still run the full `loadEnv`, so an AI misconfiguration still fails them. #298's fail-loud contract is unchanged. Each failing request now names the variables in its log entry.
5. **`/api/healthz` stays env-free.** An invalid env still reports `ok` there. This is a known limit; `env.invalid` at boot is the signal.
6. **This record is the one home for the diagnostic shape.** AGENTS.md is unchanged.

The client response is unchanged: the route's generic `{ error: 'internal' }` 500 with no `set-cookie`, and `schemas/openapi.yaml` is untouched.

## Alternatives considered

- **Log `error.name` only (issue option B):** the smallest change. But `Error` does not tell an env failure apart from a database outage, so diagnosis is still guesswork.
- **Log the error message:** `loadEnv` messages are safe today, but other errors are not. A database driver or a thrown `Error` can carry credentials or user input in its message. The test at `src/app/api/auth/register/route.test.ts` proves that such a message stays out of the log. An allow-list stays safe when a new error type appears.
- **Fail boot on an invalid env:** fail-loud at the earliest point. But it changes `pnpm dev:bg` and `pnpm e2e` boot behaviour, and Next does not document what happens when `register` throws. Log-only keeps every environment that boots today booting.
- **Decouple the account env from the AI env (issue option A):** sign-in would survive an AI misconfiguration. It changes the env contract that #298 shipped, and narrows fail-loud. It stays the open alternative, to combine with this diagnosis, not to replace it.
- **Put the helper in `src/app/server/`:** that is where the routes' other helpers live. But `.dependency-cruiser.cjs` forbids `src/instrumentation.ts` from importing `src/app/**`, and a second copy for startup would break canonicality.

## Consequences

- An env misconfiguration shows up once at boot as `env.invalid` and again on every failing request, both naming the variables. Neither entry carries a value.
- A database outage and a code bug both still log `errorName: 'Error'`. Telling them apart is out of scope.
- A future route catch must call `logFailure`. A raw `logger.error({ event })` in `src/app/api` drops the cause again. Review checks this; no lint rule enforces it.
- `errorName` comes from `error.name`. An error class that puts input into its `name` would leak it. The repo's error classes all use fixed names.
- Server logs only change: no response, contract, dependency or boot-behaviour change, so no product changeset is needed.
