# Changesets

Releases are driven by changesets. Run `pnpm changeset` in a feature branch to describe a user-visible change; the release workflow opens a version PR and tags `main` when it merges.

## Merging the version PR

The release workflow opens and updates the "Version Packages" PR as `github-actions`. Workflow runs triggered by that identity's own create and update events do not execute, so the PR arrives without the three checks branch protection requires: `All checks passed`, `Lockfile–manifest consistency` and `PR diff size guard`.

1. The owner closes the PR and reopens it. The reopen event comes from a person, so the three required checks run.
2. Each later bot update puts the PR back in that state: every merged PR that carries a changeset force-pushes the version branch. Close and reopen again before merging.
3. Merge only after the three required checks pass on the PR's current head. Do not admin-merge to skip them; `enforce_admins` is off, so the server does not refuse an administrator.

## Known Limitations

- The procedure was performed once, unwritten, on PR #517 (2026-12-09). The next version PR is the first to follow it as written; [#522](https://github.com/DankerMu/mindsprout/issues/522) tracks that release.
- Bot-triggered runs that never execute stay on the PR as `action_required` or failed entries. They are not check results.
