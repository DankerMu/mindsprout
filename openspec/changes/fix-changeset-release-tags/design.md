# Design

## Context

The pinned Changesets action scans root publish stdout for `New tag:` before it pushes a tag and creates a GitHub Release. CLI 3.0.3 instead prints `Created git tags:`. The action also invokes publish after ordinary pushes, so blindly reconciling the current version would backfill `v0.2.0`, which issue #519 explicitly excludes.

Change surface: `.github/workflows/release.yml`, one paired `scripts/changesets-release.mjs` / `.test.mjs`, and the existing `scripts/test-guardrails.sh` runner. No new package command is introduced.

Must preserve: Changesets Version Packages creation, pinned action behavior and token permissions, root tag format `v<version>`, generated changelog consumption, idempotent no-op on ordinary pushes, and no historical backfill.

Must add/change: first-parent version-bump detection, remote tag/Release state reconciliation, exact action marker emission, a `RUNNER_TEMP` request handoff, and post-action remote verification.

Governing invariant: a workflow run requests publication only for a new first-parent package version with both remote artifacts absent, and a requested publication succeeds only when both remote artifacts exist afterward.

Sibling surfaces: the version-bump producer, local CLI tag creator, action stdout parser, remote tag ref, GitHub Release, API/token boundary, idempotent and partial states, and verification step share this invariant.

Seams under test: the real script entrypoints (`publish` and `verify`) in temporary Git repositories against a local HTTP GitHub fixture and a fake CLI that prints the observed CLI 3.0.3 output. Tests never invoke a real remote or push.

Required evidence:

- new version + `Created git tags:` → exactly one `New tag: v<version>` marker and a request file; simulated remote completion then verifies
- unchanged version + missing remote artifacts → no CLI/API/marker, preventing `v0.2.0` backfill
- either remote artifact present without the other → explicit partial-state failure with no marker/request
- both artifacts present → no duplicate publish
- CLI failure or success without the local tag → nonzero with no marker/request
- post-action missing tag/Release or API failure → nonzero; ordinary no-request verification is a no-op

Non-goals: no `v0.2.0` backfill, no npm/registry publish, no dependency update, no application runtime change, no live remote mutation in tests, and no custom duplicate of the action's tag-push/Release implementation.

Review focus: first-parent merge semantics, idempotent/partial-state matrix, exact stdout/token handling, `RUNNER_TEMP` lifecycle, and proof that post-action verification cannot be skipped after a request.

## Risks / Trade-offs

- [A current-version guard accidentally backfills history] → Compare `HEAD^1:package.json`; unchanged versions return before CLI or remote API calls, with a dedicated regression.
- [A retry sees exactly one remote artifact] → Reject both partial states as an explicit manual-recovery policy rather than depending on commit-mode-specific push idempotence; only both-absent publishes and both-present no-ops are automatic.
- [Action output changes again] → The script derives state from Git and GitHub rather than parsing CLI output; the observed CLI text is only a fixture, while the pinned action receives its exact required marker.
- [Verification leaves sensitive data or scratch state] → Request files contain only tag/repository metadata under `RUNNER_TEMP`; API errors omit bodies and tokens, and tests use dummy credentials.

## Migration Plan

Merge the workflow change without any historical tag operation. The first future first-parent version bump exercises the new path; ordinary merges remain no-ops. Rollback restores the previous workflow, but any already-published remote artifacts remain untouched and are never deleted by this change.
