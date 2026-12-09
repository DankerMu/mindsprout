# Proposal

## Why

Release run `48233554684` succeeded while Changesets CLI 3.0.3 created only a runner-local `v0.2.0`: the pinned action requires `New tag:` in publish stdout, but the CLI emits `Created git tags:`. Future releases need deterministic remote publication and verification, not another silent success.

- Issue type: release bugfix
- Fixture level: expanded
- Upstream suggested level: absent (expanded: production workflow, remote publish, credentials, file IO, and rollback states)
- Blast radius: duplicate or missing tags/Releases, accidental historical backfill, or false-green publication
- Selected risk packs: Release / packaging / dependency compatibility; Error handling / rollback / partial outputs; Auth / permissions / secrets; File IO / path safety / overwrite; Concurrency / shared state / ordering; Legacy compatibility / examples
- Evidence floor: deterministic temp-git/local-HTTP regression cases pass through `pnpm test:guardrails`, with no real remote mutation; workflow and documentation gates pass

## What Changes

- Add one release publication entry that compares first-parent package versions, reconciles local/remote tag state, emits the pinned action's exact `New tag:` contract only when the new version has both remote artifacts absent, and records a verification request in `RUNNER_TEMP`.
- Add a post-action verification step that requires both the remote tag and GitHub Release whenever publication was requested; a version bump whose action skips publish is also verified and fails when unpublished, while unchanged-version no-request runs remain no-ops.
- Retain every pending Release run and reject historical version rollbacks so queue replacement and version reversion cannot silently skip or backfill a release.
- Add temp-git and local-HTTP regression coverage to `pnpm test:guardrails`, including the actual CLI 3.0.3 output, idempotent and partial-state rejection coverage, and a no-backfill guard. Do not backfill `v0.2.0` or change product runtime code.

## Capabilities

### New Capabilities

- `changeset-release`: version-bump detection, tag/Release reconciliation, publication handoff, and post-publication remote verification

### Modified Capabilities

None.

## Impact

Touches `.github/workflows/release.yml`, a paired release script and Node regression test, `scripts/test-guardrails.sh`, OpenSpec, and decision 0051. No application source, dependency, database, registry publish, historical tag push, or Version Packages content changes.
