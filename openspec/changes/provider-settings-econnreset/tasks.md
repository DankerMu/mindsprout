## 1. The provider-settings server read without an idle keep-alive socket

Risk packs:

- Concurrency / ordering — selected: the test client's socket reuse against the server's idle close; proven by 1.1's reproduction and 1.3's green.
- Error handling — selected: a reset must stay visible, not be retried away, unless the evidence shows idle-socket reuse (A); proven by the PR's recorded mechanism and the fix choice of proposal item 3.
- Not selected: Public API, Schema, Auth, File IO, Resource limits, Legacy, Release, Docs (nothing in the product changes); Config (`playwright.config.ts`, `scripts/e2e-server.mjs` unchanged; if the diagnosis requires a change there, the level is raised first).

- [ ] 1.1 Diagnose with the minimal reproduction of proposal item 1: measure the server's idle-close time, then sweep 1–2 ms steps across about ±20 ms of it (20 runs per step) with the two controls, observed through socket close timestamps or `NODE_DEBUG=net,http`; record `node -v` and `keepAliveTimeoutBuffer` for runner and server. Record per idle time the runs and their outcome (ok / ECONNRESET / other) and the trace at each reset. Verify: the mechanism is named against the expected signatures. Exit: at 2,000 attempts or 60 minutes without a mechanism, stop and report (proposal item 5). Scratch code is removed before the PR.
- [ ] 1.2 Record the deterministic red for the diagnosed mechanism on the unchanged code (a kept regression guard, or the recorded reproduction runs when a kept guard would itself be timing-flaky; the PR says which).
- [ ] 1.3 Apply the fix of proposal item 3. Verify (green):
  - `pnpm verify-ui "Save, test and clear" --repeat-each=20` → 20/20 passed;
  - the reproduction of 1.1, pointed at the fixed read path, no longer resets;
  - full `pnpm e2e` 3 rounds in a row → 0 failures of this test, each round's duration and total recorded;
  - `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check` pass.
- [ ] 1.4 Assess the sibling late `page.request` / `context.request` calls (proposal item 4): fix through one helper where they share the mechanism, or record why each is not exposed. Verify: `pnpm verify-ui "provider-settings|chat-panel|account-admin" --repeat-each=3` passes (a regression check only).
- [ ] 1.5 The required CI E2E job passes on the PR head on its first attempt (a rerun does not count).
