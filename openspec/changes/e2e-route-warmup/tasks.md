# Tasks

## Risk packs

- **Concurrency / shared state / ordering — selected.** The warm-up runs once before both workers start; it must keep the administrator the first account and leave the database as the tests expect it. Covered by the "changes nothing" scenario.
- **Error handling / rollback / partial outputs — selected.** A redirecting page or any unexpected status fails the whole run before any test. Covered by the redirect and 500 scenarios (one red run each, recorded in the PR).
- **Auth / permissions / secrets — selected.** The warm-up uses the administrator session that the setup already creates; it must not log out, register, or touch provider settings or keys. OPTIONS runs no handler code; covered by 1.3. No key value is read or logged.
- Public API / CLI, Config, File IO, Schema, Resource limits, Legacy compatibility, Release, Docs — not selected: no product surface, config key or file format changes.

## 1. Warm-up

- [x] 1.1 Add the route warm-up to `e2e/global-setup.ts` after the administrator registration (closes #848, #852). Verify (e2e): `pnpm e2e` passes in full; the PR quotes the setup's per-request lines (every page 200, every route handler 204), and the first-run elapsed times show the compile happening in setup.
- [x] 1.2 A page answering a redirect and a request answering 500 each fail the run, naming the method, path and status. Verify: one temporary red run each, output recorded in the pull request, not committed.
- [x] 1.3 The warm-up changes nothing. Verify: with a temporary `throw` appended after the warm-up in `e2e/global-setup.ts` (not committed), run `pnpm e2e` so no test starts; then a one-off `psql` read of the local `app_e2e` database shows one account (the administrator), one unexpired session for it, no map, no chat entry and no provider setting. Output recorded in the pull request, not committed.
