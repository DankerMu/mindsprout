# Proposal: diff-guard-numstat

Issue type: bug (gate)
Fixture level: expanded
Upstream suggested level: absent. Expanded, because `scripts/check-diff-size.sh` runs the required `PR diff size guard` check (`constraints.yaml` `severity: block`). It gets the gate-integrity treatment: full cross-review and `pnpm test:guardrails` evidence.
Blast radius: every pull request to `main`.

- A guard that undercounts lets oversized PRs merge unreviewed. #331 had 440 changed lines, and the guard counted 368.
- A guard that overcounts or crashes blocks every PR.

The fix makes counting stricter. PRs that sat near the limit may now fail. That is intended, and it is not a weaker gate.

Selected risk packs:

- **Public API/script entry:** `scripts/check-diff-size.sh`, the body of a required check. Proven by the guardrail section 9 cases.
- **Config:** the counting rule in `openspec/specs/ci-diff-guard`. Proven by the spec delta and by the PR #331 recount.
- **Error handling:** fail closed. An unresolvable base or a failing `git diff` must still exit non-zero; neither may count as 0. Proven by two existing section 9 cases: the unresolvable-base case and `diff guard (git diff fails: no merge base)`, which forces `git diff` itself to fail. Both must stay red and print no count.
- **Not selected:**
  - Schema, Auth, File IO, Concurrency and Resource limits: the guard reads one diff and one config value.
  - Legacy: there is no consumer of the old count other than the check verdict.
  - Release: nothing is published.
  - AGENTS needs no change, because it states only the 400-line limit.
- **Documentation (selected):** decision 0017 (`decisions/implemented/bug-fix/0017-root-diff-exclusions.md:25`) records the counting expression as unchanged. A new bug-fix record, `decisions/implemented/bug-fix/0041-count-diff-lines-like-numstat.md`, decides the numstat count and the blank-line choice. It partially supersedes 0017 on the counting expression only and cross-links it. `pnpm decisions:check` passes. The supersession grep (`grep -ril "counting expression\|\[+-\]\[^+-\]" decisions/`) finds only 0017.

Governing invariant: the guard's count equals the sum of the added and deleted columns of `git diff --numstat`, run with the same `--diff-filter=ACMR --ignore-all-space <base>...HEAD` and the same pathspec exclusions. A binary file contributes 0. Every line a diff adds or removes is counted, including lines whose content starts with `-` or `+` and blank lines.

Evidence floor:

- **Red:** these new section 9 fixtures fail against the current script. Each asserts the exact output line `Changed lines (excluding lockfiles/snapshots/records): <n> (limit: 400)`.
  - **(L401)** 401 added lines `- item N` → exit 1, `401`. The old regex counts 0 and accepts.
  - **(L400)** 400 such lines → exit 0, `400`. The old regex prints `0`, so the exact line makes it red.
  - **(B401)** 201 content lines plus 200 blank lines, all added → exit 1, `401`. The old regex counts 201.
  - **(D)** An intermediate commit adds a file of 300 `- item N` lines. The fixture commit keeps that file at the same path and replaces its contents with 50 ordinary lines, so git reports it as modified (M), not as deleted plus added. The guard runs with the intermediate commit as its base → exit 0, `350`. The old regex counts 50, and an awk that sums only column 1 also gives 50.
  - **(BIN)** A binary file (for example 4 KB from `head -c 4096 /dev/urandom`, which contains NUL) is added → exit 0, `0`.
  - **(R)** An intermediate commit adds a file of 100 ordinary lines. The fixture commit renames it with `git mv` and appends 5 lines, staying within git's rename-similarity threshold. The guard runs with the intermediate commit as its base → exit 0, `5`. Only the edit counts, and the rename row parses.
  - For (D) and (R), `commit_fixture`/`assert_fixture_delta`/`restore_fixture` are extended, or a sibling helper is added, so that the intermediate commit is the base. Both commits are rolled back to `$diff_base` afterwards, and the worktree-clean check at the end of section 9 still holds.
- **Green:** `pnpm test:guardrails` exits 0, with the new cases plus every existing section 9 case PASS, and the residue sweep PASS.
- **PR #331 recount:** in a throwaway worktree detached at `1f2afb8`, `env -u PR_LABELS bash <repo>/scripts/check-diff-size.sh 696936d` exits 1 and prints exactly `Changed lines (excluding lockfiles/snapshots/records): 440 (limit: 400)`. The worktree is removed afterwards.
- **Historical recount:** in a worktree detached at `ad97d5b`, base `ad97d5b^`, the guard exits 1 and prints `...: 1845 (limit: 400)`. The old regex gave 1684.
- **Fail closed:** the existing unresolvable-base and `git diff fails: no merge base` cases stay PASS (rejected, no `Changed lines`). Mutation bite: change the capture to `NUMSTAT=$(git diff …) || true`. The guard then prints `Changed lines …: 0`, and the no-merge-base case's `--absent "Changed lines"` assertion must turn red. The implementer reports that bite and reverts the mutation.
- `pnpm lint` and `pnpm fmt:check` pass. `shellcheck` passes if the repo runs it.

## Why

Issue #332. `scripts/check-diff-size.sh:44` counts `^[+-][^+-]`. The second class was meant to drop the `+++`/`---` file headers. It also drops real changed lines whose content starts with `-` or `+`, such as markdown lists, YAML sequences and `--flag`, and every blank line. Section 9's fixtures never contained such lines, so the bug went untested.

## What Changes

- **`scripts/check-diff-size.sh`:** count with `git diff --numstat` using the same filter, whitespace option and pathspec, and sum columns 1 and 2 with awk. A binary file (`-` columns) counts 0.
  - The numstat output is captured before it is summed, so a failing `git diff` aborts under `set -euo pipefail` instead of yielding 0.
  - The header comment and the printed line keep their wording.
- **`scripts/test-guardrails.sh` section 9:** new fixtures (L401), (L400), (B401), (D), (BIN) and (R), as listed in the Evidence floor.

  They reuse `fixture_lines`, `commit_fixture`, `assert_fixture_delta` and `restore_fixture`, or extend them. Existing cases stay unchanged.

- **Spec delta for `ci-diff-guard`:**
  - The counting clause becomes "the sum of `git diff --numstat` added and deleted lines with the same filter, whitespace option and pathspec".
  - The exclusions requirement drops "line-count expression" from its unchanged list, and its historical scenario carries the numstat recount of `ad97d5b`.
  - The four scenarios it keeps also get their missing spaces back (`more than400` → `more than 400`, `reports0`, `contains401`, `reports401`, `unchanged400-line`). These are whitespace-only repairs with no change in meaning.

## Impact

Gate behaviour: counts rise to the true numstat value. There is no threshold, exclusion, label or workflow change.

- Decision record 0041 (bug-fix) records the counting change, following the 0017 precedent. The 400-line rule is unchanged.
- No changeset: nothing is user-visible.
- The upstream eng-init template (`.claude/skills/eng-init/references/aux-file-templates.md:771`) has the same regex. It is out of scope, and it is reported in the PR as an upstream note.

Closes #332.
