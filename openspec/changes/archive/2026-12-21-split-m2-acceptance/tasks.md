# Tasks

## Risk packs

- Selected: Concurrency / shared state / ordering. The tests run on 2 workers, possibly in parallel. Each must create its own users, contexts and map and share nothing through module state. Covered by 1.2 (each test alone) and 1.3 (full run).
- Selected: Legacy compatibility / examples. Every assertion of the old test must survive the split. Covered by 1.1 (the assertion map).
- Selected: Resource limits. The 30 s budget per test is the subject. Covered by the CI durations in 1.3.
- Not selected: Public API / CLI (no route changes); Config (`playwright.config.ts` untouched by rule); File IO (screenshots keep their names, listed in the spec); Schema; Auth / secrets (the e2e administrator credentials already in `e2e/support/session.ts`); Error handling (no product path changes); Release; Documentation (no doc names this test).
- Coordination: #707 (wait for 已保存 before unloading an editor document) closed on 2026-12-18, so its waits are already in the base. No other open issue edits this file.

## 1. Split

- [x] 1.1 Split "M2 acceptance — two devices, pending-edit recovery and owner-only maps" (base `e5c3083`, `e2e/m2-acceptance.spec.ts:238-378`) into the three tests of `acceptance-walks` "The M2 acceptance walk is three independent tests".
  - Tests 2 and 3 register Alice through the API (`context.request.post('/api/auth/register')`) in their own contextA, seed her map with `seedRecords` and `envelopeOf` (`e2e/support/seed.ts`), and keep a page in contextA for `readRecord` and Alice's library. They do not use the `session` or `adminPage` fixtures of `e2e/support/session.ts`. The administrator signs in through the form with `authenticate`, as before.
  - Boundary steps: `signOut(deviceB)` (old `:330`) is dropped, because Bob and the administrator each get a fresh contextB. `signOut(bob)` (old `:363`) stays in test 2 as the end of the #342 guard.
  - Shared setup (contexts, noise collectors, Alice's API registration and seed) goes into helpers in the spec file, not copied per test.
  - The PR carries a table mapping each row below to its new test and line. Verify: no row is unmapped, and `git diff` shows no retry, skip, `test.slow`, `test.setTimeout`, or `playwright.config.ts` change (the `setTimeout` inside #342's list delay moves with Bob's scenario and stays).

  | Old lines        | Assertion                                                                                                                                                      |
  | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | 262-264, 137-182 | Alice registers via form; map built via UI; floating position finite and not `{0,0}`; record equals built map                                                  |
  | 265-269          | editor opens the map with the expected rendering                                                                                                               |
  | 271-280          | device B signs in via form; library lists exactly `[map.title]` linking to `/maps/<id>`; opens with the same rendering                                         |
  | 281-282          | device B reads a record equal to the map; screenshot `second-device`                                                                                           |
  | 284-297          | sign-out in the library tab; rename gets PUT 401; session-expired notice visible; record unchanged                                                             |
  | 298-300          | 重新登录 link `href` `/login?next=%2F`, `target` `_blank`                                                                                                      |
  | 301-310          | popup login opens the library, not the editor; screenshot `relogin-library`                                                                                    |
  | 311-313          | editor keeps its document and URL                                                                                                                              |
  | 314-322          | next rename PUT 204; notice and link gone; same document; record equals `recovered`                                                                            |
  | 323-328          | rendering after Escape; screenshot `relogin-recovered`; rendering after reload                                                                                 |
  | 331-346          | Bob registers via form; own map id differs; rename; library lists exactly `['Bob 的私有导图']` with its href; no link to Alice's map; screenshot `bob-library` |
  | 347-349          | Alice's library after reload lists exactly `[map.title]`; no link to Bob's map                                                                                 |
  | 350-351          | Bob gets the 404 page (status 404, text, back link, no editor); screenshot `bob-not-found`; Alice's record unchanged                                           |
  | 352-363          | delayed list load; 返回导图列表; library lists exactly Bob's map; `signOut(bob)`                                                                               |
  | 365-372          | admin signs in via form; session `{ username, isAdmin: true }`; 404 page; screenshot `admin-not-found`; Alice's record unchanged                               |
  | 373              | zero noise on every page of the scenario                                                                                                                       |

- [x] 1.2 Each new test passes alone. Verify: `pnpm verify-ui "two devices and pending-edit recovery"`, `pnpm verify-ui "owner-only maps for another user"`, `pnpm verify-ui "owner-only maps for the administrator"`: each exits 0 and reports exactly `1 passed`.
- [x] 1.3 Full run and durations. Verify: full `pnpm e2e` exits 0 with zero skips; `pnpm duplicate-code` is green (it scans `src/` only, so duplication inside `e2e/` is a review item). Record in the PR the three tests' durations from the list-reporter lines `(NN.Ns)` of the PR's CI "E2E (Playwright)" job: scenario 1 ≤ 20 s and scenarios 2 and 3 ≤ 10 s each, so each keeps at least 10 s of the 30 s budget. Basis: the issue's screenshot offsets on run 49057980091 put scenario 1 at about 18–20 s, scenario 2 at 6–8 s and scenario 3 at about 4 s in the slowest sample. A test above its bound is reported in the PR, not hidden.

## 2. Close

- [x] 2.1 Archive the change after merge. Verify: `openspec validate --specs --strict`.
