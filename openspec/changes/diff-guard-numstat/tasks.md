# Tasks

## 1. Count changed lines like git diff --numstat

- [ ] 1.1 Add section 9 fixtures (L401), (L400), (B401), (D), (BIN) and (R) in `scripts/test-guardrails.sh`. Each asserts the exact count line (proposal Evidence floor). (D) and (R) use a two-commit setup: the intermediate commit is the guard's base, and (D) modifies its file in place (M, not D+A). Show them red against the current script; (BIN) and (R) may already pass, so record that.

- [ ] 1.2 `scripts/check-diff-size.sh`: replace the `grep -c '^[+-][^+-]'` count with the sum of the `git diff --numstat` columns, using the same arguments. Binary rows count 0. A failing diff stays fail-closed.
- [ ] 1.3 Verify:
  - `pnpm test:guardrails`;
  - the worktree recounts: `1f2afb8` with base `696936d` reports 440; `ad97d5b` with base `ad97d5b^` reports 1845;
  - the fail-closed mutation bite: `NUMSTAT=$(git diff …) || true` turns the existing no-merge-base case red (`Changed lines …: 0` printed); then revert;
  - `pnpm decisions:check` after adding record 0041;
  - `pnpm lint`, `pnpm fmt:check`.

Selected risk packs:

- Public API/script entry → 1.1, 1.3.
- Config (counting rule) → spec delta, 1.3 recounts.
- Error handling (fail closed) → the existing unresolvable-base and no-merge-base cases, plus the mutation bite.
- Documentation → decision record 0041, which partially supersedes 0017 on the counting expression.

Not selected: Schema, Auth, File IO, Concurrency, Resource limits, Legacy, Release (see proposal).

- [ ] 1.4 Add `decisions/implemented/bug-fix/0041-count-diff-lines-like-numstat.md` (problem, decision, alternatives, consequences). It partially supersedes 0017's "counting expression unchanged" and cross-links it.
