# Tasks

## Risk packs

- Selected: Config / project setup. A required CI job's workflow changes. Covered by 1.1 (`pnpm test:guardrails`, the diff check) and 1.2 (red and green CI runs).
- Selected: Auth / permissions / secrets. Traces carry e2e request data. Covered by design.md "Secrets"; 1.2 lists the files in the artifact.
- Selected: Error handling / rollback / partial outputs. The step must fire on failure and not on success. Covered by 1.2.
- Selected: Legacy compatibility / examples. The `ui-evidence` step and every other contract clause stay. Covered by 1.1.
- Not selected: Public API / CLI; File IO (the upload reads a gitignored directory); Schema; Concurrency (one job, one step); Resource limits (7-day retention bounds storage); Release; Documentation (no doc lists the CI artifacts; the spec does).

## 1. Workflow

- [x] 1.1 Add the `e2e-failure-artifacts` step to the E2E job in `.github/workflows/ci.yml` as design.md describes. Verify: `pnpm test:guardrails` exit 0. `git diff origin/main -- .github/workflows/ci.yml` shows only the added step.
- [x] 1.2 Prove both branches on CI. CI runs only on `pull_request` and on pushes to `main`, so:
  - Open a draft PR from a throwaway branch `agent/800-artifact-probe` that is based on 1.1 and changes one assertion in `e2e/canvas-editing.spec.ts` so it fails.
  - Expected: the E2E job is red, and `gh run download <run> -n e2e-failure-artifacts` holds that test's `trace.zip`, `test-failed-1.png` and `error-context.md`. The same run also lists the `ui-evidence` artifact.
  - Record in the PR the run ID, the artifact file listing and the artifact names, because the artifact expires after 7 days.
  - Close the draft PR unmerged and delete its branch.
  - In each attempt of the PR's own green run, the `e2e-failure-artifacts` step is `skipped` (`gh api repos/{owner}/{repo}/actions/runs/<id>/attempts/<n>/jobs`). Artifacts persist across attempts, so the run-level artifact list is not the check.

## 2. Evidence for #800

- [x] 2.1 Stop any e2e server, then run `pnpm verify-ui "opens a new root and a measured forest" --repeat-each=30`. Expected: exit 0 and `30 passed`. Record in the PR what was observed and what is inferred about the 2026-12-13 failure.
- [x] 2.2 Full `pnpm e2e` exit 0, zero skips.
- [x] 2.3 Account for each #800 acceptance criterion in the PR body and in a comment on #800. Criterion 1 (classify the cause) is not met: give the reason, keep observation apart from inference, and cite the current create path (`src/components/library/MapLibrary.tsx:306-337`, changed by #675) and the warm-up (c7cf971). Criterion 4 (shared helper) does not apply, because no helper changes. Give the evidence for criteria 2, 3, 5 and 6. The PR closes #800; a recurrence gets a new issue built from its trace.

## 3. Close

- [ ] 3.1 Archive the change after merge. Verify: `openspec validate --specs --strict`.
