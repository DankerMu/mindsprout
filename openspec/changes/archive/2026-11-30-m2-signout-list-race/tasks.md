# Tasks

## 1. Order Bob's sign-out after the library list load

- [x] 1.1 Add the 300 ms route delay around the `返回导图列表` step. It sits on the `bob` page only and matches only `GET` with a pathname of exactly `/api/maps`. Show `pnpm verify-ui "M2 acceptance"` red at `:359` with two 401 `/api/maps` entries, 3 of 3 runs.
- [x] 1.2 Add the list-rendered wait before `signOut(bob)`. Show `pnpm verify-ui "M2 acceptance" --repeat-each=10` at 10/10.
- [x] 1.3 Symptom B: run full `pnpm e2e` 5 rounds in a row, recording the `m2-acceptance` duration and result for each round. Only these runs count for B. Report one of these outcomes:
  - the timed-out step (from the trace, or from the failure output's call log if the trace is unreadable) and its fix;
  - proof that B shares A's root cause;
  - "not reproduced", in which case the PR says `Refs #342` and B gets a follow-up.
- [x] 1.4 Run `pnpm lint`, `pnpm fmt:check`, `pnpm typecheck` and `openspec validate m2-signout-list-race --strict --no-interactive`. The required CI E2E job must pass on the PR head on its first attempt.

Selected risk packs:

- Concurrency/ordering → 1.1, 1.2.
- Error handling (401 and `/login` contracts kept) → the unchanged `signOut()` assertions and the untouched `account-auth.spec.ts` delayed-401 test.

Not selected: see proposal.
