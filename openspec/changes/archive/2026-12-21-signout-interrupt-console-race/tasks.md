## 1. Wait for the console events before the login document

Risk packs:

- Concurrency / ordering — selected: the document release must be ordered after every 401 of both paths is issued, answered and console-logged; proven by 1.2's red and 1.3's green.
- Error handling — selected: the old session's requests still return 401 and the final URL stays `/login`; proven by the unchanged assertions of the test (`:242-248`).
- Not selected: Public API, Schema, Auth logic, File IO, Resource limits, Legacy, Release, Docs (nothing in the product or the gates changes); Config (`playwright.config.ts`, `next.config.ts` unchanged).

- [x] 1.1 Diagnose. With the temporary event-order log of the proposal (listeners registered before `returnLink.click()`), run `pnpm verify-ui "Sign out survives a protected link interrupting login" --repeat-each=30`, one full `pnpm e2e` round, and the gate experiment on the second queued `GET /api/maps`. Record per run the per-path counts of request / response / requestfailed / console and their order against the release. Verify: the mechanism is named with that evidence. Exit: if 30 repeats, one full round and the gate experiment establish no mechanism, stop and report (proposal item 5). The log is removed before the PR.
- [x] 1.2 Add the guard of proposal item 2 (the second queued `GET /api/maps` held on a gate the test releases after a fixed constant; per-path issued / responded / console-logged compared with the derived expected counts, `/api/maps` 2 and `/api/auth/session` 1), or the one the diagnosis requires. Verify (red): on the unchanged wait, `pnpm verify-ui "Sign out survives a protected link interrupting login" --repeat-each=5` fails 5 of 5 runs, with the failure message naming the unpaired path and its counts (or `missing console event` at `:248` if the mechanism allows that literal red). Record the runs.
- [x] 1.3 Register the request, response and console listeners before `returnLink.click()`, and before `heldDocument.release()` wait until each path's requests are all issued (by the derived count) and each has its 401 response and console event, under an explicit, readable timeout. Verify (green):
  - `pnpm verify-ui "Sign out survives a protected link interrupting login" --repeat-each=20` → 20/20 passed;
  - full `pnpm e2e` 3 rounds in a row → 0 failures of this test, each round's duration and total recorded;
  - `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check` pass.
- [x] 1.4 Assess `:97` and the `:257` loop by event order (proposal item 4): fix, or record why each is not exposed. Verify: `pnpm verify-ui "account-auth" --repeat-each=5` passes (regression check only).
- [x] 1.5 The required CI E2E job passes on the PR head on its first attempt (a rerun does not count).
