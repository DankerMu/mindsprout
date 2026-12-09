# Tasks

## 1. Deterministic release-contract regression

- [x] 1.1 Add `scripts/changesets-release.test.mjs` with temp-git and local-HTTP fixtures for the new-version CLI 3.0.3 marker, ordinary-push no-backfill, already-published no-op, tag-present Release-missing and Release-present tag-missing partial-state rejections, CLI failure/missing local tag, and post-action verification failures; wire it into `scripts/test-guardrails.sh` and retain the expected red result from `pnpm test:guardrails` before the production script exists
- [x] 1.2 Map selected risk packs to this evidence: Release/packaging = CLI/action marker; Error/rollback = incomplete and inconsistent states; Auth/secrets = dummy token and no token/error-body logs; File IO = `RUNNER_TEMP` request only; Concurrency/ordering = idempotent and partial-state cases; Legacy compatibility = unchanged-version no-backfill and exact CLI 3.0.3 output

## 2. Reconciled and verified publication

- [x] 2.1 Implement `scripts/changesets-release.mjs` `publish` and `verify` modes and update `.github/workflows/release.yml` to invoke both while preserving the pinned action, and verify `pnpm test:guardrails` passes with no real remote mutation
- [x] 2.2 Ship decision 0051 and the new capability spec, then verify `openspec validate fix-changeset-release-tags --strict --no-interactive`, `pnpm lint`, `pnpm fmt:check`, `pnpm docs:check`, and `pnpm decisions:check`; record explicitly that `v0.2.0` backfill and live remote mutation were not performed
- [x] 2.3 Close round-1 review findings: retain all pending release runs, reject historical version rollbacks, make no-request verification fail when an action bypass leaves a new version unpublished, and rerun all scoped checks
- [x] 2.4 Add workflow-driven action orchestration evidence using a temporary bare remote and loopback API; prove markerless legacy publish, omitted verification, remaining-changeset action bypass, historical rollback, and pending-run replacement cannot silently succeed
- [x] 2.5 Bind publish/requestless-verify version derivation to immutable `GITHUB_SHA`; make the action harness execute `runVersion`'s version/commit/branch transition and prove unchanged-event no-op plus changed-event failure/idempotence after `HEAD` moves
