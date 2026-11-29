---
id: 0041
title: Count diff guard lines like git diff --numstat
kind: bug-fix
status: implemented
date: 2026-11-29
---

# Count diff guard lines like git diff --numstat

## Problem

`scripts/check-diff-size.sh` counted changed lines with `grep -c '^[+-][^+-]'`. The second character class was meant to skip the `+++`/`---` file headers. It also skipped real changed lines whose content starts with `-` or `+`, such as markdown lists, YAML sequences and `--flag` lines, and it skipped every changed blank line. The guard undercounted: PR #331 changed 440 lines and the guard reported 368, so an oversized PR passed the required `PR diff size guard` check (#332).

## Decision

The guard counts changed lines as the sum of the added and deleted columns of `git diff --numstat`. It runs with the same `--diff-filter=ACMR --ignore-all-space <base>...HEAD` arguments and the same pathspec exclusions as before.

- Every added or deleted line counts, including blank lines and lines whose content starts with `-` or `+`.
- A binary file (numstat `-` columns) counts 0.
- A rename row counts only its edited lines.
- The numstat output is captured before it is summed, so a failing `git diff` still aborts under `set -euo pipefail` and never counts as 0.

This partially supersedes [decision 0017](0017-root-diff-exclusions.md) on one point only: 0017 kept the counting expression unchanged, and this record replaces that expression. 0017's glob-magic exclusions stand. The 400-line limit, the inclusive boundary, the exact `diff-limit-exempt` label, the exclusion list, fail-closed behaviour and the printed `Changed lines …` line are unchanged.

## Alternatives considered

- **Skip the header lines, then count `^[+-]`:** this reimplements the unified-diff format in shell. A hunk line such as `-- a/x` can still be mistaken for a header, and every new edge case needs another regex.
- **Keep excluding blank lines:** the old exclusion was a side effect of the regex, never a decision. A changed blank line is a reviewed line.
- **Count binary files by size or as a fixed cost:** a binary file has no reviewable lines, and the generated binaries the guard cares about are already excluded by path.

## Consequences

- Counts rise to the true numstat value. PR #331 (`696936d...1f2afb8`) recounts to 440 and fails the limit; `ad97d5b^...ad97d5b` recounts to 1845, up from 1684. PRs that sat just under the limit may now fail; that is the intended, stricter gate, not a threshold change.
- `scripts/test-guardrails.sh` section 9 asserts exact counts for 401 and 400 list lines, blank lines, a modification's deleted side, a binary file and a rename. The existing unresolvable-base and no-merge-base cases keep proving fail-closed behaviour.
- The upstream eng-init template carries the same regex. It is outside this repository and is reported as an upstream note.
- No application behaviour or dependency changes, so no product changeset is needed.
