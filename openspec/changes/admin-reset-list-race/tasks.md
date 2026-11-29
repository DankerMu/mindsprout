# Tasks

## 1. Order the admin reset variant's logout after the user list load

- [ ] 1.1 Add a temporary gate on `GET /api/admin/users` (`admin reset` variant only, pathname exact) that holds the list until the direct logout has returned 204. Show `pnpm verify-ui "Genuine admin reset expiry"` red 3 of 3, with trace or call-log evidence that the reset-button `locator.click` is the hanging step. Then remove the gate.
- [ ] 1.2 Add the button-enabled wait before the logout. Show `--repeat-each=10` at 10/10, and all three variants green.
- [ ] 1.3 Run full `pnpm e2e` 5 rounds in a row, with 0 failures for the three "Genuine … expiry" variants. Record each round.
- [ ] 1.4 Run `pnpm lint`, `pnpm fmt:check`, `pnpm typecheck` and `openspec validate admin-reset-list-race --strict --no-interactive`. The CI E2E job must pass on its first attempt.

Selected risk packs:

- Concurrency/ordering → 1.1, 1.2.
- Error handling (expiry contract kept) → the unchanged assertions, exercised by 1.2 and 1.3.

Not selected: see proposal.
