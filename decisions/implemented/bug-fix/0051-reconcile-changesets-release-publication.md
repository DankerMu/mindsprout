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

- **Gate publication on a first-parent package-version change.** Equal current and `HEAD^1` versions return before CLI or remote API calls. This preserves ordinary-push no-ops and prevents historical backfill.
- **Reconcile actual local and remote state instead of parsing CLI output.** For a version bump, require both remote artifacts when already published, ensure the local tag exists only when needed, and emit the pinned action's exact `New tag: v<version>` marker only when both the remote tag and GitHub Release are absent. Either artifact present without the other is an explicit partial-state failure requiring manual recovery, a conservative policy that avoids depending on action commit-mode-specific retry behavior.
- **Verify requested publication after the action.** A credential-free request under `RUNNER_TEMP` drives a separate workflow step that requires both remote artifacts and a successful GitHub API response. CLI, API, inconsistent-state, and missing-result failures are nonzero.
- **Keep the pinned action's push/Release implementation.** The repository script supplies state and verification rather than duplicating token use or remote mutations. Tests use temporary Git repositories, a local HTTP fixture, and dummy credentials; they never push a real tag or create a real Release.

## Alternatives considered

- **Only replace `tag` with `git-tag`:** rejected because it changes the deprecated command name without producing the action's required `New tag:` stdout or verifying remote results.
- **Emit `New tag:` unconditionally after every CLI success:** rejected because ordinary pushes would repeatedly attempt old releases and #519 itself would backfill `v0.2.0`.
- **Move all tag pushing and Release creation into a repository script:** rejected as unnecessary duplication of the pinned action's authenticated remote behavior and changelog handling.
- **Keep relying on action exit status alone:** rejected because the observed missing publication returned success with `published: false`.

## Consequences

- Future first-parent version bumps publish only when both remote artifacts are absent and must pass post-action verification. Partial remote states fail explicitly for manual recovery rather than receiving automatic retries; ordinary merges neither query nor backfill old versions.
- The workflow gains one authenticated read-before-publish and one read-after-publish boundary; tokens and API error bodies are never logged. Request metadata is confined to `RUNNER_TEMP`.
- `v0.2.0` remains untouched and requires a separate owner decision. No npm/registry publication, dependency update, or application runtime behavior is introduced.
- `pnpm test:guardrails` now proves the CLI 3.0.3 output contract, no-backfill guard, idempotence and partial states, local creation failures, and remote verification failures without real remote side effects.
