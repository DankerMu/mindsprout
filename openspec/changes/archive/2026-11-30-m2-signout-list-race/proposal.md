# Proposal: m2-signout-list-race

Issue type: test (flaky e2e)
Fixture level: compact
Upstream suggested level: absent. Compact, because only `e2e/m2-acceptance.spec.ts` changes. There is no product code, no shared configuration and no gate edit. The expanded triggers (shared entrypoint, auth logic, gate) are not touched.
Blast radius: the block-level e2e gate (CI layer7).

- Wrong ordering keeps `m2-acceptance` flaky. Every PR then risks an unrelated red, which tempts reruns or weaker assertions.
- A fix that declares the 401, or loosens the zero-noise assertion, would hide a real regression.

Selected risk packs:

- **Concurrency / ordering:** Bob's sign-out must be ordered after the library's last list load. Proven by a deterministic delay on Bob's `GET /api/maps` (below), red before the fix and green after.
- **Error handling:** the old session's requests still return 401, and the final URL after an explicit sign-out stays exactly `/login` (#244). Proven by the unchanged `signOut()` helper assertions and `e2e/account-auth.spec.ts` "Sign out wins over a delayed library 401", which is untouched.
- **Not selected:**
  - Public API, Schema, Auth logic, File IO, Resource limits, Legacy, Release, Docs: nothing in the product or the gates changes.
  - Config: `playwright.config.ts` is out of scope (no timeout or retries change).

Governing invariant: in `m2-acceptance`, an explicit sign-out from the library happens only after the library has rendered the list from its last, uncancelled `list()` load. No list request is in flight or queued when logout reaches the server. The zero-noise assertion (`m2-acceptance.spec.ts:359`) stays unchanged, and no 401 is declared.

Interface:

1. **The wait.** In `e2e/m2-acceptance.spec.ts`, after `await expect(bob).toHaveURL('/')` (`:348`) and before `signOut(bob)` (`:349`), add `await expect(bob.getByRole('listitem').getByRole('link')).toHaveText(['Bob 的私有导图'])`. Only the last uncancelled `list()` writes the list (`MapLibrary.tsx:221-222`), so this waits for the final list response under both StrictMode's double load and production's single load.
2. **The regression guard, in the same test.** Just before clicking `返回导图列表` (`:347`), route Bob's requests through a handler that waits a fixed 300 ms before `route.continue()`. The handler sits on the `bob` page only, and its predicate matches only `GET` with a pathname of exactly `/api/maps`, following the `isPath` style of `account-auth.spec.ts:97`. The route is removed with `bob.unroute` once the list has rendered.
   - **Before the fix:** `signOut` runs while the first (StrictMode) request is still held. Logout lands at about T0+100 ms. Both list requests then return 401: the first is released at about T0+300 ms, and the queued second runs after it. So `:359` fails deterministically with two `401 (Unauthorized)` `/api/maps` noise entries.
   - This red reproduces the race class "sign-out while a list request is in flight". The CI interleaving (first request 200, queued second 401) is one instance of that class. The fix (item 1) removes the whole class.
   - **After the fix:** the wait outlasts both delayed requests, and the run is clean.
   - The delay is a constant with a comment naming the race it forces.
3. **Symptom B (timeout).** Reproduce before deciding. B's hypothesis is a 30 s budget exhausted under full-suite load, so only full `pnpm e2e` runs count as B evidence. Run the full `pnpm e2e` 5 times in a row, recording the `m2-acceptance` duration and result for each round. The `verify-ui --repeat-each=10` run proves A only.
   - If a timeout recurs, name the step that ran out of budget and fix that step. The evidence is its trace (`retain-on-failure`). If the trace zip is unreadable, as the baseline one was, use Playwright's failure output instead: the running action, its call log and the spec line. A higher timeout, retries or a weaker assertion are not allowed.
   - If no timeout recurs in the 5 rounds, that is weak evidence. At the observed ~15% failure rate, 5 clean rounds happen about 44% of the time. Then:
     - If the code or the trace proves the timeout shares symptom A's root cause, show it, and the fix closes both.
     - Otherwise #342 is **not** closed by this PR. The PR says `Refs #342`. The orchestrator files a follow-up issue for symptom B with the run evidence, or leaves #342 open for B, and reports to the owner.

Must preserve:

- `:359` `for (const noise of collectors) expect(await noise()).toEqual([])`, unchanged.
- No new 401 declaration on Bob's page.
- `signOut()` still asserts the final `/login` URL.
- `playwright.config.ts` `timeout: 30_000` and `retries: 0`, unchanged.
- `reactStrictMode`, unchanged.
- Every other step of the test and every other spec, unchanged.

Not in this change:

- The secondary note in #342 (`account-auth.spec.ts` `login()` does not wait for `data-hydrated`). It has a different root cause and gets a separate issue if needed.
- Aborting queued `list()` calls on sign-out. That is the product-side alternative, a larger cross-context change.

Evidence floor:

- **Red:** with only interface item 2 applied, `pnpm verify-ui "M2 acceptance"` fails at `:359` on 3 of 3 runs, with two 401 `/api/maps` noise entries. The `signOut()` `/login` assertion still passes.
- **Green:**
  - With items 1 and 2 applied, `pnpm verify-ui "M2 acceptance" --repeat-each=10` gives 10/10 passed.
  - Full `pnpm e2e` 5 rounds in a row give 0 `m2-acceptance` failures, with each round's duration and total recorded.
- **Symptom B:** the conclusion from item 3, with run counts, durations and any trace step.
- `pnpm lint`, `pnpm fmt:check`, `pnpm typecheck` and `openspec validate m2-signout-list-race --strict --no-interactive` pass.
- The required CI E2E job passes on the PR head on its first attempt. A rerun does not count.

## Why

Issue #342. `m2-acceptance` signs Bob out as soon as the URL becomes `/`. In dev, StrictMode mounts the library's load effect twice, so two `list()` calls run, and the repository queue sends the second only after the first returns. Logout can reach the server between the two, and the queued request then returns 401. Chromium logs that 401 as a resource error, and the zero-noise assertion fails. The deadline is 2026-12-12 (14-day flaky rule).

## What Changes

`e2e/m2-acceptance.spec.ts` only. It gets one wait before Bob's sign-out, plus a 300 ms route delay on Bob's list requests that makes the race deterministic. Symptom B is investigated and either fixed in the test with trace evidence or reported with run evidence.

## Impact

Tests only. No product code, decision record or changeset. The PR closes #342 only if symptom B is fixed from trace evidence or proven to share A's root cause. Otherwise it references #342, and B is tracked as described in interface item 3.
