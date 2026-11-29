# Proposal: admin-reset-list-race

Issue type: test (flaky e2e)
Fixture level: compact
Upstream suggested level: absent. Compact, because only `e2e/account-auth.spec.ts` changes, inside the `admin reset` variant of the "Genuine … expiry" loop (`:256-312`). There is no product code, no shared configuration and no gate edit.
Blast radius: the block-level e2e gate (CI layer7).

- Wrong ordering keeps the variant flaky. #356 records one 30 s timeout in 5 full rounds.
- A fix that declares an extra 401, or weakens the expiry assertions, would hide a real regression.

Selected risk packs:

- **Concurrency / ordering:** the test's direct logout (`:283`) must be ordered after the admin user list has loaded and rendered the reset button. Proven by a temporary red gate that holds the list until the logout has returned 204. The gate reproduces the race deterministically and is not in the final diff. The fixed wait then passes repeated and full-suite runs.
- **Error handling:** the expiry contract is kept: `password-reset` returns 401, the final URL is exactly `/login?next=%2Fadmin`, and `observed.noise()` is empty with only the existing `password-reset` 401 declared. Proven by the unchanged assertions `:296-306`.
- **Not selected:** Public API, Schema, Auth logic, Config, File IO, Resource limits, Legacy, Release, Docs. Nothing in the product, configuration or gates changes.

Governing invariant: in the `admin reset` variant, the session is revoked only after the admin list has rendered the reset button from its last, uncancelled load. The click therefore always finds the button, and the 401 the test observes is the `password-reset` request's own, as the variant intends.

Interface:

1. **The wait.** In the `admin reset` branch, after `await expect(page.getByTestId('session-username')).toHaveText(account.username)` (`:282`) and before the logout (`:283`), add ``await expect(page.getByRole('button', { name: `重置密码 ${account.username}`, exact: true })).toBeEnabled()``. Only the last uncancelled list load sets `ready` and renders the button (`AdminUserList.tsx:86-90`, `:155-171`), so this holds under StrictMode's double load and production's single load. The `library` and `admin list` variants are unchanged.
2. **Red reproduction, temporary and not in the final diff.**
   - In the `admin reset` variant, route `GET /api/admin/users` (pathname exactly `/api/admin/users`, not `…/password-reset`) through a gate. The gate holds every list request until the test's direct logout has returned 204, then continues it.
   - The list then always returns 401. `AdminUserList` goes `expired`, renders nothing and assigns `/login?next=%2Fadmin`. The reset click waits for a button that never appears, until the 30 s test timeout.
   - A fixed delay is not used for the red. The `session-username` assertion polls with a backoff of up to 500 ms, and the first logout compiles on a fresh dev server, so a 300 ms delay would often lose the race and pass.
   - The gate cannot stay after the fix: the button wait needs the list, and the list would wait for the logout, which deadlocks. So the final diff contains only interface item 1. The fix is deterministic by construction, because the logout is ordered after the observed `ready` state.

Must preserve:

- The `library` and `admin list` variants, unchanged.
- The admin reset's declared response, the `password-reset` 401 only.
- The `denied` 401 assertion.
- The exact `/login?next=%2Fadmin` document and URL assertions.
- `observed.noise()` empty.
- The `finally` cleanup.
- `playwright.config.ts` `timeout: 30_000` and `retries: 0`, unchanged.

Not in this change: product-side cancellation of in-flight list loads on logout.

Evidence floor:

- **Red:** with only the temporary gate (item 2) applied, `pnpm verify-ui "Genuine admin reset expiry"` fails 3 of 3. Each run shows that the click is the step that hangs: the trace (`retain-on-failure`) or Playwright's failure output has a running `locator.click` waiting for `getByRole('button', { name: '重置密码 e2e-admin' })`, and the navigation to `/login?next=%2Fadmin`. "Test timeout" alone is not enough, because the click's own error is masked by the `finally`/`denied` errors (#356). The gate is then removed, and `git diff` shows no gate code.
- **Green:**
  - With interface item 1 only (the gate from item 2 removed), `pnpm verify-ui "Genuine admin reset expiry" --repeat-each=10` gives 10/10 passed.
  - `pnpm verify-ui "Genuine (library|admin list|admin reset) expiry"` passes all three variants.
  - Full `pnpm e2e` 5 rounds in a row give 0 failures for the three variants, with each round's result recorded.
- `pnpm lint`, `pnpm fmt:check`, `pnpm typecheck` and `openspec validate admin-reset-list-race --strict --no-interactive` pass.
- The required CI E2E job passes on the PR head on its first attempt.

## Why

Issue #356. The `admin reset` variant revokes the session as soon as `session-username` is shown. The admin user list is a separate request, and nothing orders it before the logout. When the list reaches the server after the logout, it returns 401, and `AdminUserList` goes `expired` and renders no reset button. The click then waits until the 30 s timeout. This is the same race class as #342. The deadline is 2026-12-13.

## What Changes

`e2e/account-auth.spec.ts`, `admin reset` variant only. It gets one button-enabled wait before the logout. The race is reproduced red with a temporary gate that does not ship.

## Impact

Tests only. No product code, decision record or changeset. Closes #356.
