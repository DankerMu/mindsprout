# Proposal

## Why

The Playwright run serves the app with `next dev` (`scripts/e2e-server.mjs`), so the first request to a route in a run pays that route's cold compile, 2–3 s on a CI runner. A test that makes the first request and waits with the default 5 s expect fails when the compile does not fit:

- #846: the first chat POST in the refusal tests (fixed per test in PR #847).
- #848: the chat-drawer stop-turn test can be the first chat POST (latent).
- #852: the narrow-header 模型设置 navigation pays the `/settings` compile (failed on CI for PR #850).

Fixing each test as it fails does not scale. On 2026-12-20 the owner chose one warm-up of every route in `e2e/global-setup.ts`, before any test runs. No assertion is loosened.

## What Changes

- **New `e2e-route-warmup`.** After the setup registers the administrator, it requests every page route and every route handler (`route.ts`) of `src/app/` once, through the administrator's session. The list is derived from the route files, so a new route (for example those of `m6-export-and-history`) is warmed without an edit. Pages answer GET with 200, unredirected; route handlers answer OPTIONS with the framework's own 204, which loads the module and runs no handler code. Any other answer fails the run. Each request prints one line with its status and elapsed time.
- Closes #848 and #852 without per-test waits.

## Impact

- Code: `e2e/global-setup.ts` and, if the derivation needs a home, one new module under `e2e/support/`.
- Not affected: the native HMR harness (`scripts/native-hmr.mjs`, #849), which does not use Playwright's global setup; the user live mode, which skips the global setup (`playwright.config.ts:34`).

## Triage

```text
Issue type: test
Fixture level: compact
Upstream suggested level: absent
Blast radius: every Playwright run (local `pnpm e2e`, CI "E2E (Playwright)"); a broken warm-up fails the whole run before any test.
Selected risk packs: Concurrency / shared state / ordering; Error handling / rollback / partial outputs; Auth / permissions / secrets
Evidence floor: full `pnpm e2e` green with the setup's per-request lines in the PR; one red run each for a redirecting page and a 500, recorded in the PR and not committed; a one-off read of the database after setup.
```

`design.md` is omitted (compact level).
