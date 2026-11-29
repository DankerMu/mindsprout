# Design: diff-guard-numstat

Change surface: `scripts/check-diff-size.sh` (counting only), plus its self-proof in `scripts/test-guardrails.sh` section 9 and the `ci-diff-guard` spec.

Must preserve:

- The check name `PR diff size guard` and the workflow `.github/workflows/pr-diff-guard.yml`, unchanged.
- The `diff-limit-exempt` exact-label pass.
- The limit read from `constraints.yaml`.
- `--diff-filter=ACMR`, `--ignore-all-space` and the pathspec exclusions: lockfiles, `__snapshots__`, `*.snapshot`, `.changeset/**` and `decisions/**`.
- The inclusive 400 boundary.
- Fail closed: an unresolvable base, an unreadable limit or a failing diff each exits non-zero and prints no count. Today a failing diff passes git's own status through, for example 128. Exit 2 is the usage error.
- The output line `Changed lines (excluding lockfiles/snapshots/records): <n> (limit: <m>)`.
- Every existing section 9 case.

Must change: the count expression, which becomes the numstat sum.

Governing invariant: count = Σ(added + deleted) over `git diff --numstat` with the identical diff arguments, binary rows counted as 0.

Sibling surfaces:

- `.github/workflows/pr-diff-guard.yml`: calls the script. Unchanged.
- `pnpm change-scope`: a different tool. It does not share the count.
- `openspec/specs/ci-diff-guard/spec.md`: updated by the delta.
- Decision 0017: its "counting expression unchanged" line is superseded on that point by the new record 0041.
- The upstream eng-init template: out of repo, so it gets a note only.

Seams under test: the script, run against fixture commits in section 9's throwaway worktree, the same seam the existing 401/400 cases use.

Decisions:

- **numstat over a smarter grep.** numstat is git's own count, so there is no diff-format parsing. A content line `-- a/x` inside a hunk cannot be mistaken for a header.
  - Alternative rejected: skip the header lines, then count `^[+-]`. That reimplements the diff format and invites new edge errors.
- **Binary files count 0.** numstat prints `-` for them. They have no reviewable lines, and the lockfile and snapshot binaries are already excluded.
- **Blank lines count.** A changed blank line is a changed line. The old exclusion was a regex side effect, never a decision.

Required evidence: see the proposal's Evidence floor.

Non-goals: the 400 threshold, the exclusion list, `--ignore-all-space`, the label logic, and any retroactive treatment of merged PRs.

Review focus:

- Fail closed under `set -euo pipefail` with command substitution, so a failing `git diff` inside `$(…)` piped to awk cannot become 0.
- Rename rows (`old => new`) and binary rows in the awk sum.
- Fixture strength: the new cases must be red on the old regex.
