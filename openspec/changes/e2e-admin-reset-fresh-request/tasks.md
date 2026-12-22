## 1. The admin reset test's late reads through a fresh context

Risk packs:

- Concurrency / ordering — selected: the reuse of an idle keep-alive socket at the server's idle close; covered by moving the two reads to `withFreshRequest`, which #896 proved with the edge sweep, and by the structural check of 1.1.
- Legacy compatibility — selected: the test's assertions and flow are unchanged; covered by the repeats and the full run of 1.1, the removed-`expect(` diff check and the screenshot-path check.
- Auth — selected: the reads must carry the right session, the admin's at `:374` and each page's own at `:396`. A 200 at `:396` would also come back with another signed-in page's cookies, so the check is structural: the diff passes `adminPage` at `:374` and the loop variable `page` at `:396`. At `:374`, the route's 403 for non-admins and the lookup of the target account also prove the admin session. `:366`'s cookie-writing login stays on `page.request`.
- Not selected:
  - Public API, Schema: no route, payload or type changes; the test reads the same two routes.
  - File IO: the screenshot paths are unchanged (checked in 1.1).
  - Resource limits: the #896 helper disposes every context, also on a throw (proven in #896).
  - Error handling: the test's failures stay `expect` failures inside the callback; the helper rethrows after dispose.
  - Release, Docs: nothing user-visible or documented changes.
  - Config: `playwright.config.ts` and `scripts/e2e-server.mjs` are unchanged (checked in 1.1).

- [ ] 1.1 Move `:374` and `:396` to `withFreshRequest`; keep `:366` on `page.request`. Verify:
  - `pnpm verify-ui "Reset signs the user out" --repeat-each=10` → 10/10 passed;
  - `pnpm verify-ui "account-admin"` passes;
  - one full `pnpm e2e` → 0 failures;
  - `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check` pass;
  - structural: grep the test's range, from `:331` to the `});` that closes it (re-found after the edit), for `(page|adminPage)\.request\.`. Expected: exactly one hit, the `page.request.post('/api/auth/login'` line. The PR quotes the command and its output;
  - no second implementation: `git grep -nE "storageState|request\.newContext|\.cookies\(\)" -- e2e` prints no line that `origin/main` does not;
  - assertions kept: every line printed by `git diff origin/main -- e2e/account-admin.spec.ts | grep -E '^-.*expect\('` comes back unchanged as a `+` line, or differs only in indentation, with two expected exceptions:
    - `:396` `expect((await page.request.get('/api/auth/session')).status()).toBe(200);` loses `page.request` by design. Its replacement still asserts `.status()` `toBe(200)` on the response from `withFreshRequest(page, …)`, inside the same `for` loop over `[oldPasswordPage, otherPage]`;
    - `:375` `expect(accountsResponse.status()).toBe(200);`, if it is rewritten inside the callback. It still asserts status 200 on the `/api/admin/users` response.
  - The PR quotes each exception's old and new line side by side;
  - `grep -c "account-admin-reset-target.png\|account-admin-reset.png" e2e/account-admin.spec.ts` → 2;
  - `git diff --exit-code origin/main -- playwright.config.ts scripts/e2e-server.mjs` → 0;
  - optional: if `gap-hook.mjs` (#896, scratch) is run over this test, the PR attaches the rows. No row in this test may have `reused: true` and `gapMs` ≥ 1500.
