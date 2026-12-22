## Why

Issue #902, a follow-up of #896. The test `Reset signs the user out and issues a temporary password` in `e2e/account-admin.spec.ts` makes two reads on a page's own request context after it has idled for seconds:

- `:374` `adminPage.request.get('/api/admin/users')`. The previous use of that agent was the `adminPage` fixture's login (`e2e/support/session.ts:39-48`).
- `:396` `page.request.get('/api/auth/session')`, once for each of two pages. The previous use of each agent was that page's login at `:366`.

The #896 gap measurement put these three reuses at 2244, 2377 and 1523 ms idle on `main` (2175, 2254 and 1548 ms on the #896 final code). Each is above the D4 threshold of 1.5 s (`openspec/changes/e2e-seed-fresh-request/design.md` D4). The mechanism is the one #892 reproduced. A keep-alive reuse within about ±2 ms of the e2e server's 6 s idle close fails with `read ECONNRESET` or `socket hang up`.

## What Changes

- `:374` reads through `withFreshRequest(adminPage, …)` (`e2e/support/seed.ts`). The status check and the JSON parse stay inside the callback, before dispose.
- `:396` reads through `withFreshRequest(page, …)` for each page and keeps the `200` assertion.
- `:366` (`page.request.post('/api/auth/login')`) stays on `page.request`. Its response writes the session cookie into the page's browser context, and `page.goto('/')` needs that cookie. A fresh context does not write cookies back.

## Fixture

```text
Issue type: test (latent e2e flake)
Fixture level: compact
Upstream suggested level: compact (agree: #902 says S, compact). The shared helper is unchanged; one spec file changes. The concurrency, auth and legacy-compatibility packs are selected, but no expanded trigger is hit: the timing is a test client's socket reuse against the e2e server, not product concurrency; no product auth code changes, and the cookie copy lives only in the test process; the legacy surface is one test's own assertions
Blast radius: the required "E2E (Playwright)" job; one test.
Selected risk packs: see tasks.md
Evidence floor: the test passes --repeat-each=10; the full `pnpm e2e` passes; lint, typecheck and fmt pass; no direct page.request / adminPage.request call is left in the test except the :366 login
```

- `design.md` is omitted (compact).
- Must preserve:
  - the assertions at `:375` (200), `:376-378` (the target account is found) and `:396` (200 for both pages);
  - the test flow and both screenshot paths, `.run/ui-evidence/account-admin-reset-target.png` (`:399`) and `.run/ui-evidence/account-admin-reset.png` (`:431`);
  - `:366` on `page.request`.

## Impact

`e2e/account-admin.spec.ts` only. No product code, decision record or changeset (test harness, exempt). Out of scope: `:48`, measured below the threshold (709 ms on `main`).
