# Tasks

## 1. One hydration-ready credential submission for browser journeys

- [x] 1.1 Add the shared helper under `e2e/support/` that waits for the named form's `data-hydrated="true"`, fills 用户名 and 密码 within that form and clicks its submit button, with no outcome assertion
- [x] 1.2 Migrate every hydrated credential submission listed in `design.md` to the helper, keeping `login()` and `authenticate()` as thin wrappers and each caller's assertions unchanged. Verify `grep -rnE "getByLabel\('(用户名|密码)'[^)]*\)\.fill\(" e2e` returns only: the helper file, `e2e/account-auth-native.spec.ts`, the two fill-then-follow-link blocks in `e2e/account-auth.spec.ts`, and the single password-only refill in `e2e/account-admin.spec.ts`. This grep is the evidence for "one implementation"
- [x] 1.3 Add a one-line comment at each exception named in `design.md` (native submission, fill-then-follow-link, admin second submission) stating why it is not synchronized
- [x] 1.4 Verify `pnpm verify-ui "account-auth" --repeat-each=10` reports 260 passed (26 tests: 16 in `account-auth.spec.ts`, 10 in `account-auth-native.spec.ts`) and `pnpm verify-ui "account-admin" --repeat-each=5` reports 30 passed (6 tests), with none skipped
- [x] 1.5 Verify `pnpm verify-ui "M2 authentication waits for hydration after load"` reports 1 passed, `pnpm verify-ui "account-auth: Native"` reports 8 passed, full `pnpm e2e` reports 176 passed, and `pnpm lint`, `pnpm typecheck` and `pnpm fmt:check` exit 0

## Risk packs

- Concurrency / shared state / ordering — selected: the change is an ordering guarantee (hydration before submit) and moves the admin 401 listener ahead of the click. Evidence: 1.4 repetitions.
- Legacy compatibility / examples — selected: native-fallback, held-hydration and failed-submission evidence must keep proving what they prove. Evidence: 1.5 (native count 8, controlled scenario green), the 1.2 grep and the 1.3 comments.
- Public API / CLI / script entry — not selected: no route or script changes.
- Config / project setup — not selected: no config changes.
- File IO / path safety / overwrite — not selected.
- Schema / columns / units / field names — not selected.
- Auth / permissions / secrets — not selected: tests use fixture credentials only; production auth is untouched.
- Resource limits / large input / discovery — not selected.
- Error handling / rollback / partial outputs — not selected: expected-401 assertions stay with callers and are covered by 1.4.
- Release / packaging / dependency compatibility — not selected: test-only, no changeset.
- Documentation / migration notes — not selected: no user or operator docs describe these helpers.
