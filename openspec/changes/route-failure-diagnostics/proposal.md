# Proposal: route-failure-diagnostics

Issue type: bug (observability)
Fixture level: expanded
Upstream suggested level: needs-triage, because of the Critical Path (`src/app/api/`) and the #298 fail-loud contract.

Expanded, because:

- the change touches 11 route catches;
- it adds a shared helper in `src/shared/`, adds a typed error to `src/shared/env.ts`, and adds a startup hook in `src/instrumentation.ts`;
- it ships a decision record.

The HTTP contract does not change.

Blast radius:

- A diagnostic that logs too much leaks secrets or user input. AGENTS.md note 3, and the anti-leak test at `src/app/api/auth/register/route.test.ts:140`.
- A wrong refactor of the 11 catches could change a route's status or body.
- A startup hook that throws could stop `pnpm dev:bg` / `pnpm e2e` from booting.

Selected risk packs:

- **Security (logging):** the diagnostic is an allow-list. It logs `event`, `errorName`, and `envFields` for an env failure. It never logs `message`, `stack`, `cause`, request data or env values. This is proven by:
  - a helper test that feeds errors carrying secrets in the message, `cause` and extra props;
  - the register test with a leaky env value.
- **Public API:** every route keeps its status, body and headers. This is proven by the unchanged route-test response assertions and by `pnpm test:contract`.
- **Config:** the startup hook logs an invalid environment, names the fields, and does not throw, so boot behaviour is unchanged. That includes a logger that fails to load. This is proven by the `instrumentation.test.ts` cases, by the e2e server and `pnpm dev:bg` booting, and by a measured invalid-env boot.
- **Not selected:** Schema, Auth logic, File IO, Concurrency, Resource limits, Legacy, Release.

Governing invariant: every unexpected failure in an API route catch writes exactly one `error` log entry. The entry has the route's existing `event` name and a safe, allow-listed cause:

- `errorName`, always;
- `envFields`, when the cause is an invalid environment.

No message text, stack, cause chain, request data or env value is ever logged, and the client still gets the route's existing generic `internal` 500.

Decisions (they go into decision record `0042`, `decisions/implemented/bug-fix/`):

1. **A typed env error.**
   - `src/shared/env.ts` exports `class EnvConfigError extends Error`, with `override readonly name = 'EnvConfigError'`, following the repo's error classes (`src/contexts/map/domain/errors.ts:8`, `src/contexts/account/domain/account.ts:5`).
   - It also has `readonly fields: readonly string[]`: the issue paths joined with `.`, deduplicated and in issue order. They are always schema keys, never values.
   - `loadEnv` throws it, and its `message` is unchanged.
   - The new `env.test.ts` assertions pin `instanceof`, `name`, `fields` and the unchanged message. The existing assertions are unchanged.
2. **One safe diagnostic helper, in `src/shared/`.** `src/shared/failure-log.ts` exports `logFailure(event: string, error: unknown): void`. It writes `logger.error({ event, errorName, ...(envFields ? { envFields } : {}) })`:
   - `errorName` is `error.name` for an `Error`, else `typeof error`;
   - `envFields` is `error.fields` for an `EnvConfigError`.

   It lives in `src/shared/` because both the routes and `src/instrumentation.ts` call it, and `.dependency-cruiser.cjs:72-76` forbids `src/instrumentation.ts` from importing `src/app/**`. The paired test is `failure-log.test.ts`.

   All 11 catches listed in issue #363 call it instead of `logger.error({ event })`. Eight of them are bare `catch {` today and become `catch (error)`:
   - `maps/route.ts:9`;
   - `maps/[id]/route.ts:94` and `:112`;
   - `auth/logout/route.ts:13`;
   - `auth/session/route.ts:11`;
   - `admin/users/route.ts:19`;
   - `admin/users/[id]/password-reset/route.ts:34`;
   - `ai/generate/route.ts:77`.

3. **Startup diagnosis, log-only.** `register()` becomes `async`, and `registerOTel(...)` stays its first statement, run synchronously.
   - Then, only when `process.env.NEXT_RUNTIME === 'nodejs'`, it dynamically imports `@/shared/env` and `@/shared/failure-log`. The dynamic import is required: the Next 16 guide says `register` runs in every runtime and asks for conditional imports (`node_modules/next/dist/docs/01-app/02-guides/instrumentation.md:72-84`).
   - It then calls `loadEnv(process.env)`. On an error it calls `logFailure('env.invalid', error)`, which gives `{ event: 'env.invalid', errorName: 'EnvConfigError', envFields }`, and returns normally, without rethrowing.
   - **The dynamic import gets its own catch.** It swallows a failure to load either module; the reachable case is the logger's construction failing at module load, for example an invalid `LOG_LEVEL`, which pino throws on (`src/shared/logger.ts:19`). The comment says so. Without it, the new import would make `register()` reject, and Next would rethrow that and stop boot. In that one case no `env.invalid` line is written, and the routes still fail as they do today.
   - Rethrowing an invalid env is rejected: it would change `dev:bg`/`e2e` boot behaviour. `next build` does not call `register` (`NEXT_PHASE` guard), so builds are unaffected.
4. **No decoupling, for now.** Account routes still run the full `loadEnv`, so an AI misconfiguration still fails them. This keeps #298's fail-loud contract unchanged. The issue lists decoupling as an option to combine with diagnosis, not to replace it. With diagnosis at boot and on every failing request, the 500s now point at their cause. The decision record notes decoupling as the open alternative.
5. **`/api/healthz` is unchanged.** Health stays env-free, and the decision record states this as a known limit.
6. **Documentation:** decision record 0042 is the one home for the diagnostic shape. AGENTS.md is unchanged.

Interface:

- `EnvConfigError` (exported from `src/shared/env.ts`).
- `logFailure(event, error)` (`src/shared/failure-log.ts`).
- `register()` becomes async and gains the startup check.
- The route files change only inside their unexpected-failure catch.

Must preserve:

- Every route's response: the status, the `{ error: 'internal' }` body, no `set-cookie`, and the existing `event` names.
- The `loadEnv` message text, its behaviour on valid input, and the existing env tests.
- OTel registration as the first, synchronous step of `register()`.
- Booting with any environment that boots today.
- `schemas/openapi.yaml`, unchanged.
- `src/shared/logger.ts` and `REDACT_PATHS`, unchanged.

Not in this change:

- Decoupling the account env from the AI env.
- Making boot fail on an invalid environment.
- Making healthz env-aware.
- Metrics, or external error reporting.
- Changing env rules (#298), or the `ai.generate` use-case logs (#299).
- Telling a database outage apart from a code bug: both stay `errorName: 'Error'`.

Evidence floor:

- **Red first:** before the change, these new tests fail:
  - `env.test.ts`: `EnvConfigError` with `name` and `fields`;
  - `failure-log.test.ts`;
  - the register acceptance case;
  - `instrumentation.test.ts`'s invalid-env case.
- **Register acceptance**, through the real path:
  - `registerAccount.mockImplementation(actual.registerAccount)` via the existing `importOriginal` in `src/app/api/auth/register/route.test.ts`.
  - `vi.stubEnv` sets `DATABASE_URL`, `NODE_ENV`, `AI_PROVIDER=anthropic`, `AI_MODEL=test-model` and `ANTHROPIC_BASE_URL=https://sk-leaky-secret.example`, and unsets `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` and `OPENAI_BASE_URL`.
  - `loadEnv` throws in `accountResources()` before any database connection.
  - The log call is exactly `{ event: 'account.register.failed', errorName: 'EnvConfigError', envFields: ['ANTHROPIC_API_KEY'] }`, and its JSON contains neither `sk-leaky-secret` nor the credentials.
  - The response is `{ error: 'internal' }` 500 with no `set-cookie`.
  - `vi.unstubAllEnvs()` runs in `afterEach`.
- **Anti-leak:** `failure-log.test.ts` covers errors whose message, `cause` and extra properties carry secrets, plus a non-`Error` throw. It asserts the exact key set with `Object.keys(...)` or `toStrictEqual`.
- **Startup:** `instrumentation.test.ts` stubs `NEXT_RUNTIME`, the six AI variables, `NODE_ENV`, `LOG_LEVEL` and `DATABASE_URL` explicitly, and runs `vi.unstubAllEnvs()` in `afterEach`. Its four cases:
  - not nodejs: no log, OTel registered;
  - nodejs with a valid env: no error log;
  - nodejs with an invalid env: one `env.invalid` entry with `envFields` and no value, `register()` resolves;
  - logger load fails (`vi.doMock` of the logger throwing): `register()` resolves and OTel is registered.
- **Every catch:** each of the 11 route tests asserts the new log shape for one unexpected failure, and every existing response assertion is unchanged. `grep -rn "logger.error({ event: '" src/app/api` has no hit.
- **Checks:**
  - `pnpm test:unit` passes, with per-file coverage at or above 90% for every touched or new file;
  - `pnpm test:contract`, `pnpm typecheck`, `pnpm lint`, `pnpm boundaries`, `pnpm dead-code`, `pnpm duplicate-code` and `pnpm fmt:check` pass;
  - `pnpm decisions:check` and `pnpm docs:check` pass;
  - `openspec validate route-failure-diagnostics --strict --no-interactive` passes.
- **Boot, valid env:**
  - `pnpm dev:bg` → `pnpm dev:status` (health OK) works, and `.run/dev.log` has no `env.invalid`;
  - `pnpm smoke` passes, then `pnpm dev:stop`;
  - `pnpm verify-ui "<one smoke test title>"` boots the e2e server and passes.
- **Boot, invalid env, measured:** `dev-bg.sh` forces `AI_PROVIDER=mock`, but a base URL without a scheme fails under any provider.
  1. Run `ANTHROPIC_BASE_URL=leaky-host.example:8080/v1 pnpm dev:bg`, then check that `pnpm dev:status` is 200: the server keeps running.
  2. `curl -X POST /api/auth/register` with a JSON body returns 500 `{"error":"internal"}`.
  3. `.run/dev.log` has exactly one `env.invalid` and one `account.register.failed`, both with `envFields: ["ANTHROPIC_BASE_URL"]`.
  4. `grep -c leaky-host .run/dev.log` prints 0.
  5. Finish with `pnpm dev:stop`.
- **Diff size:** measured with `scripts/check-diff-size.sh origin/main`. If it is over 400, the PR carries `diff-limit-exempt`. The justification:
  - the issue's acceptance criteria require all 11 catches on the one helper;
  - landing it atomically keeps a single failure-logging pattern in `src/app/api`;
  - it keeps one Critical Path cross-review over the helper contract and its users.

## Why

Issue #363. A misconfigured AI provider env made registration (and every account route) return 500, with only `{"event":"account.register.failed"}` in the log. `loadEnv` already names the variable, without its value, but every route catch drops the error. Health stays `ok`, so nothing points at the cause. It was hit during the #315 live acceptance.

## What Changes

- A typed `EnvConfigError` carries the field names.
- One allow-listed `logFailure` helper in `src/shared/` is used by all 11 API route catches and the startup check.
- A log-only startup env check runs in `instrumentation.ts`.
- Decision record 0042 documents the diagnostic shape and the choices above.

## Impact

Server logs only: there is no response, contract or boot-behaviour change. Critical Path: full cross-review, with smoke and contract evidence. Closes #363.
