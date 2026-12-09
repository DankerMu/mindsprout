---
id: 0051
title: Reconcile and verify Changesets release publication
kind: bug-fix
status: implemented
date: 2026-12-09
---

# Reconcile and verify Changesets release publication

## Problem

The pinned Changesets action pushes a root tag and creates a GitHub Release only when publish stdout contains `New tag:`. Changesets CLI 3.0.3 instead prints `Created git tags:`, so the action returned `published: false` while the workflow succeeded and the tag remained only in the disposable runner. Simply renaming the deprecated CLI command cannot fix that parser mismatch, and blindly publishing any missing current version would implicitly backfill `v0.2.0`, which issue #519 excludes.

## Decision

- **Gate publication on a genuinely new first-parent package version.** Equal current and `${GITHUB_SHA}^1` versions return before CLI or remote API calls. A current version already present in first-parent package history is rejected as a rollback, preventing both ordinary and rollback-driven historical backfill.
- **Retain every pending release run.** The workflow concurrency group uses `queue: max` with active cancellation disabled so a later ordinary merge cannot replace the only pending version-bump run.
- **Reconcile actual local and remote state instead of parsing CLI output.** For a version bump, require both remote artifacts when already published, ensure the local tag exists only when needed, and emit the pinned action's exact `New tag: v<version>` marker only when both the remote tag and GitHub Release are absent. Either artifact present without the other is an explicit partial-state failure requiring manual recovery, a conservative policy that avoids depending on action commit-mode-specific retry behavior.
- **Verify publication after the action, including action bypass.** A credential-free request under `RUNNER_TEMP` normally drives a separate workflow step that requires both remote artifacts and a successful GitHub API response. If no request exists, unchanged versions remain no-ops, but a first-parent version change must still prove both current remote artifacts; this catches the action's remaining-changeset `runVersion` branch instead of silently succeeding. Version, first-parent, and historical checks read `GITHUB_SHA` Git objects rather than the post-action workspace or `HEAD`, because `runVersion` commits and switches branches. CLI, API, historical, inconsistent-state, and missing-result failures are nonzero.
- **Keep the pinned action's push/Release implementation.** The repository script supplies state and verification rather than duplicating token use or remote mutations. Tests use temporary Git repositories, a local HTTP fixture, and dummy credentials; they never push a real tag or create a real Release.

## Alternatives considered

- **Only replace `tag` with `git-tag`:** rejected because it changes the deprecated command name without producing the action's required `New tag:` stdout or verifying remote results.
- **Emit `New tag:` unconditionally after every CLI success:** rejected because ordinary pushes would repeatedly attempt old releases and #519 itself would backfill `v0.2.0`.
- **Move all tag pushing and Release creation into a repository script:** rejected as unnecessary duplication of the pinned action's authenticated remote behavior and changelog handling.
- **Keep relying on action exit status alone:** rejected because the observed missing publication returned success with `published: false`.

## Consequences

- Future first-parent version bumps publish only when both remote artifacts are absent and must pass post-action verification. Partial remote states fail explicitly for manual recovery rather than receiving automatic retries; ordinary merges neither query nor backfill old versions.
- The workflow gains one authenticated read-before-publish and one read-after-publish boundary; tokens and API error bodies are never logged. Request metadata is confined to `RUNNER_TEMP`.
- The Version Packages PR still reaches `main` through a manual step this record does not automate: runs triggered by the bot's own create and update events do not execute, so the owner closes and reopens the PR to run the three required checks, again after each bot update, and never admin-merges to skip them (owner decision on [#523](https://github.com/DankerMu/mindsprout/issues/523), 2026-12-09). Procedure: [`.changeset/README.md`](../../../.changeset/README.md#merging-the-version-pr). Creating the PR under another identity would remove the step at the cost of a new credential; that needs its own record.
- `v0.2.0` remains untouched and requires a separate owner decision. No npm/registry publication, dependency update, or application runtime behavior is introduced.
- `pnpm test:guardrails` now proves the CLI 3.0.3 output contract, pending-run retention, ordinary and rollback no-backfill guards, idempotence and partial states, local creation failures, action `runVersion` bypass, workflow marker/verification wiring, and remote verification failures using only temporary repositories and loopback HTTP.
