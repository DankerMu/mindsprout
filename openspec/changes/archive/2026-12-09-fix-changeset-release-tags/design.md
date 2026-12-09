# Design

## Context

The pinned Changesets action scans root publish stdout for `New tag:` before it pushes a tag and creates a GitHub Release. CLI 3.0.3 instead prints `Created git tags:`. The action also invokes publish after ordinary pushes, so blindly reconciling the current version would backfill `v0.2.0`, which issue #519 explicitly excludes.

Change surface: `.github/workflows/release.yml`, one paired `scripts/changesets-release.mjs` / `.test.mjs`, and the existing `scripts/test-guardrails.sh` runner. No new package command is introduced.

Must preserve: Changesets Version Packages creation, pinned action behavior and token permissions, root tag format `v<version>`, generated changelog consumption, idempotent no-op on ordinary pushes, and no historical backfill.

Must add/change: first-parent new-version detection with historical-version rejection, pending-run retention, remote tag/Release state reconciliation, exact action marker emission, a `RUNNER_TEMP` request handoff, action-bypass detection, and post-action remote verification.

Governing invariant: every queued run is retained; a workflow run requests publication only for a genuinely new first-parent package version with both remote artifacts absent, and every version-bump run either publishes or verifies both remote artifacts afterward or fails. Ordinary unchanged-version runs remain no-ops.

Sibling surfaces: the workflow pending queue, version-bump producer and its first-parent history, local CLI tag creator, action publish/version branch and stdout parser, remote tag ref, GitHub Release, API/token boundary, idempotent and partial states, request file, and verification step share this invariant.

Seams under test: the real script entrypoints (`publish` and `verify`) plus a workflow-driven source-faithful action harness in temporary Git/bare repositories against a loopback HTTP GitHub fixture and a fake CLI that prints the observed two-line CLI 3.0.3 output. Tests never invoke a real remote.

Required evidence:

- new version + `Created git tags:` → exactly one `New tag: v<version>` marker and a request file; the workflow-driven action harness pushes to a temporary bare remote, creates a loopback Release, then runs the configured verification step
- unchanged version + missing remote artifacts → no CLI/API/marker, preventing `v0.2.0` backfill
- a rollback to a version already present in first-parent package history → explicit historical-version failure before CLI/API/marker/request
- an action `runVersion` fixture executes the configured version command and moves `HEAD` to its release branch: an unchanged event remains a verification no-op, a changed event with missing artifacts fails against the immutable event tag, and a changed event with both artifacts already present verifies idempotently
- markerless legacy publish or an omitted workflow verification step → the workflow-driven regression fails
- workflow concurrency retains multiple pending runs and never cancels active publication
- either remote artifact present without the other → explicit partial-state failure with no marker/request
- both artifacts present → no duplicate publish
- CLI failure or success without the local tag → nonzero with no marker/request
- post-action missing tag/Release or API failure → nonzero; ordinary unchanged-version no-request verification is a no-op

Non-goals: no `v0.2.0` backfill, no npm/registry publish, no dependency update, no application runtime change, no live remote mutation in tests, and no custom duplicate of the action's tag-push/Release implementation.

Review focus: first-parent merge semantics, idempotent/partial-state matrix, exact stdout/token handling, `RUNNER_TEMP` lifecycle, and proof that post-action verification cannot be skipped after a request.

## Risks / Trade-offs

- [A current-version guard accidentally backfills history] → Compare `HEAD^1:package.json`; unchanged versions return before CLI or remote API calls, and a version already present in first-parent package history is rejected, with ordinary and three-commit rollback regressions.
- [A pending version run is replaced by an ordinary merge] → Use GitHub's supported `queue: max` with `cancel-in-progress: false`; the workflow contract regression prevents a return to pending-run replacement.
- [The action selects `runVersion` instead of publish] → Verification derives the expected tag from first-parent state when no request exists; unchanged versions no-op, while a version bump must prove both remote artifacts or fail.
- [A retry sees exactly one remote artifact] → Reject both partial states as an explicit manual-recovery policy rather than depending on commit-mode-specific push idempotence; only both-absent publishes and both-present no-ops are automatic.
- [Action output changes again] → The script derives state from Git and GitHub rather than parsing CLI output; the observed CLI text is only a fixture, while the pinned action receives its exact required marker.
- [Verification leaves sensitive data or scratch state] → Request files contain only tag/repository metadata under `RUNNER_TEMP`; API errors omit bodies and tokens, and tests use dummy credentials.

## Migration Plan

Merge the workflow change without any historical tag operation. The first future first-parent version bump exercises the new path; ordinary merges remain no-ops. Rollback restores the previous workflow, but any already-published remote artifacts remain untouched and are never deleted by this change.
