## 1. Shared e2e session requests without an idle keep-alive socket

Risk packs:

- Concurrency / ordering — selected: the client's socket reuse against the server's idle close; covered by the sweep of 1.2 and the gap measurement of 1.4.
- Resource limits — selected: one context per helper call, disposed on every path; covered by the dispose-on-throw case of 1.3 and the duration budget of 1.5.
- Legacy compatibility — selected: every existing caller of `seedRecords`, `readRecord` and `readRoots` keeps its signature and results; covered by the 3 full runs of 1.5.
- Error handling — selected: status errors keep their messages and a reset stays visible (no retry); covered by the status probes and the no-retry checks of 1.3.
- Auth — not selected: the helper copies the session cookie into a test-only context, but the routes it calls set no cookie, the binding header is optional (`src/app/server/account-services.ts:161`) and the copy stays in the test process's memory (design D3).
- Not selected: Public API, Schema, File IO, Release, Docs (nothing in the product changes); Config (`playwright.config.ts` and `scripts/e2e-server.mjs` unchanged, checked in 1.3).

- [x] 1.1 Record the before baseline on `main`: 3 full `pnpm e2e` rounds, each round's duration and pass count.
- [x] 1.2 Rebuild the #892 edge probe as a temporary spec under `e2e/` (removed before commit), with the method in the #896 comment: register on a fresh browser context, idle N ms from the end of the first response, then one `GET /api/maps/<id>` through the code path under test, observed with `diagnostics_channel`. Sweep N = 5990–6010 ms in 2 ms steps, 20 runs per step, plus the controls at 3000 and 9000 ms.
  - Red: on `page.request` (the unchanged `readRecord`), resets appear only near the measured close time; record them.
  - Green: through `readRecord` after 1.3, 0 `read ECONNRESET` and 0 `socket hang up`, and no second request reuses the first socket.
  - Record `node -v`. Budget: at most 1,000 attempts.
- [x] 1.3 Implement D1–D3: `withFreshRequest` in `e2e/support/seed.ts`; `seedRecords` and `readRecord` through it; `provider-settings.spec.ts` and `ai-live-user-provider.spec.ts:190` through it.
  - Status probes, temporary in 1.2's spec, which keep a handle on each context the helper opens by wrapping `request.newContext` of the `@playwright/test` `request` object inside the probe (seed.ts calls it at call time) and restoring it afterwards:
    - `seedRecords(page, [{ key: 'probe', value: { schemaVersion: 1 } }])` (no `map`; `PUT /api/maps/[id]` answers 400 `invalid-map`, `src/app/api/maps/[id]/route.ts:56`) throws exactly `seed: status 400 for key probe`, and a `get` on the kept context then rejects (disposed);
    - `readRecord(signedOut, 'probe')`, where `signedOut` is a page of a new browser context that never registered (so `GET /api/maps/probe` answers 401, `requireUser`), throws exactly `read: status 401 for key probe`, and the kept context is disposed;
    - `readRecord(page, 'absent-key')` returns `undefined` (404).
  - The exact status of each probe is recorded in the PR as observed.
  - Verify:
    - `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check` and `pnpm dead-code` pass;
    - `git grep -nE "storageState|request\.newContext" -- e2e` lists only `seed.ts` and the excluded contexts of Must preserve;
    - `git diff --exit-code origin/main -- playwright.config.ts scripts/e2e-server.mjs` exits 0;
    - `git grep -n maxRetries -- e2e` prints nothing;
    - `git diff origin/main -- e2e | grep -E '^-.*expect\('` prints only lines that reappear unchanged as `+` lines (moved, not removed); the PR lists them.
- [x] 1.4 Re-measure the gaps with `gap-hook.mjs` (from the #896 comment, `NODE_OPTIONS=--import`) over one full `pnpm e2e` on the fixed code, and once on `main` if the #892 data lacks a call site. List every keep-alive reuse with idle of 1.5 s or more and apply D4 to each, `storedEntries` included. Write `storedEntries`'s measured first-call idle and the decision into design.md D4 "Result". Verify: after any D4 move, a re-run shows no reuse idle of 1.5 s or more that was below 1.5 s on `main`; any reuse already at 1.5 s or more on `main` has a follow-up issue named in the PR.
- [x] 1.5 3 full `pnpm e2e` rounds on the final code: 0 failures. Record each round's duration and the before/after median delta against 1.1. Stop if the delta exceeds 5 % (D5).
- [x] 1.6 The live-user rehearsal: `AI_PROVIDER=mock E2E_LIVE_USER_BASE_URL=http://127.0.0.1:9 E2E_LIVE_USER_API_KEY=rehearsal E2E_LIVE_USER_MODEL=rehearsal pnpm e2e:live:user` passes and prints `cleanup: settings null`. No paid key is set or read.
- [ ] 1.7 The required CI E2E job passes on the PR head on its first attempt.
