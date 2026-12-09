# Spec Delta

## Purpose

Ensure each Changesets version-bump merge produces the intended remote tag and GitHub Release without silently succeeding when publication is incomplete.

## ADDED Requirements

### Requirement: Publication is limited to new version-bump commits

The Release workflow SHALL compare the current root package version with the version in the first parent. If they are equal, publication SHALL be a no-op even when that historical version lacks remote artifacts, so an old version is never implicitly backfilled. If they differ, the workflow SHALL reconcile only the current version's tag and GitHub Release. A run whose remote tag and GitHub Release already both exist SHALL NOT publish a duplicate. A run with exactly one remote artifact present SHALL fail as a partial remote state requiring explicit manual recovery rather than relying on action commit-mode-specific retry behavior.

#### Scenario: Ordinary merge does not backfill a historical version

- **WHEN** the current and first-parent package versions are equal and the current historical version lacks a remote tag or GitHub Release
- **THEN** the publication entry performs no CLI invocation, remote API call, marker output, or publication request

#### Scenario: Already published version is idempotent

- **WHEN** a version-bump commit's current version already has both the remote tag and GitHub Release
- **THEN** the workflow succeeds without invoking the CLI or requesting another publication

#### Scenario: Remote Release exists without its tag

- **WHEN** a version-bump commit has a remote GitHub Release for the current version but the corresponding remote tag is absent
- **THEN** the workflow fails with a partial-state error requiring manual recovery and does not request publication

### Requirement: Publication handoff reconciles local and remote state

For a new version with both remote artifacts absent, the workflow SHALL ensure the local `v<version>` tag exists, using the installed Changesets CLI only when that local tag is absent, and SHALL emit exactly `New tag: v<version>` for the pinned action. A remote tag without its GitHub Release SHALL fail before any marker or publication request so partial recovery remains an explicit manual decision. CLI failure, or CLI success without the expected local tag, SHALL likewise fail before any marker or publication request. Publication request metadata SHALL contain no credentials and SHALL be stored under `RUNNER_TEMP`.

#### Scenario: CLI 3.0.3 output is compatible with the pinned action

- **WHEN** a new version lacks both remote artifacts and the installed CLI prints `Created git tags:` while creating the local tag
- **THEN** the publish entry emits `New tag: v<version>` and records a credential-free verification request under `RUNNER_TEMP`

#### Scenario: Existing remote tag without its Release fails explicitly

- **WHEN** a new version has its remote tag but lacks the GitHub Release
- **THEN** the publish entry fails with a partial-state error and emits no action marker or verification request

#### Scenario: Local tag creation fails or is absent

- **WHEN** the CLI exits nonzero, or exits successfully without creating the expected local tag
- **THEN** publication fails before emitting an action marker or writing a verification request

### Requirement: Requested publication is verified remotely

After the pinned action finishes, the workflow SHALL use the recorded request to verify that both the remote tag and GitHub Release exist. A missing artifact or GitHub API failure SHALL make the workflow fail rather than silently succeed. With no publication request, verification SHALL be a no-op. Regression tests SHALL exercise these states using temporary Git repositories and local HTTP fixtures without mutating a real remote repository.

#### Scenario: Completed remote publication verifies

- **WHEN** publication was requested and both the remote tag and GitHub Release are subsequently available
- **THEN** post-action verification succeeds

#### Scenario: Missing remote result fails loudly

- **WHEN** publication was requested but the remote tag, GitHub Release, or successful GitHub API response is absent afterward
- **THEN** verification exits nonzero and names the missing or failed publication result

#### Scenario: Regression coverage never mutates a real remote

- **WHEN** the deterministic CLI 3.0.3, idempotence, partial-state, no-backfill, failure, and verification scenarios run in the guardrail suite
- **THEN** they use only temporary Git repositories and local HTTP fixtures, with no real tag push or GitHub Release creation
