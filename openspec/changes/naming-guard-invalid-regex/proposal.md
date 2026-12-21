## Why

`.git-hooks/check-naming.sh` matches paths with `[[ "$f" =~ $FORBIDDEN_SUFFIX_RE ]]` and `[[ "$scratch_subject" =~ $SCRATCH_DIR_RE ]]` inside `check_path`. When a joined regex does not compile, bash returns 2, `if` treats it as "no match", and `set -e` does not apply inside an `if` condition. Every path is then accepted, while the hook still prints `FORBIDDEN_SUFFIX_RE source: constraints.yaml` (#888). Reproduced on `main` `5fa6985` with an unbalanced `forbidden_suffixes` pattern (`foo_v2.ts` exits 0; staged prints `staged paths conform.`) and with `paths: ["(tmp"]` (`wip/x.ts` exits 0). bash 3.2 is silent, and bash 5.3 prints `invalid regex` on stderr but still exits 0. Since #887, a quoted pattern with whitespace before `#` (`- "(_v[0-9]+ #x)$"`) is cut at the comment and reaches the same state. Both callers, `.husky/pre-commit` and `.claude/hooks/pre-write-naming.sh`, are bypassed.

## What Changes

- After the regexes are loaded and before the `source:` lines are printed, the hook test-compiles each joined regex once with the same bash `=~` engine (`rc=0; [[ "" =~ $RE ]] || rc=$?`). On `rc` 2 it prints `check-naming.sh: invalid FORBIDDEN_SUFFIX_RE: <re>` or `check-naming.sh: invalid SCRATCH_DIR_RE: <re>` on stderr and exits 2, as the hook already does for an invalid exempt prefix or `css_modules` root.
- `scripts/test-guardrails.sh` gains cases next to case (l): an unbalanced suffix pattern (write-time and staged), an uncompilable scratch path entry (`["(tmp", "wip"]`), and the `#887` shape `- "(_v[0-9]+ #x)$"`. Each exits 2 with the `invalid … RE` line and without the `source:` line.

## Fixture

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent (issue-scribe issue, S). Override of the expanded triggers "parser/reader" and "shared entrypoint": the change adds a load-time check that only turns a silent accept-all into exit 2; the parsed value of every compilable configuration is unchanged; both callers run the same check-naming.sh path the guardrail cases execute
Blast radius: a whole rule (suffix or scratchpad) silently accepts every path at commit and at write time
Selected risk packs: Config / project setup (constraints.yaml values that do not compile); Error handling (fail closed, exit 2, readable message); gate integrity (Critical Path .git-hooks/)
Evidence floor: the new cases red on the unchanged hook (exit 0), green after (exit 2 + exact message, no source lines); every existing case unchanged; the suite passes under the PATH bash (5.x) and under /bin/bash 3.2 (see tasks.md 1.2)
```

- `design.md` is omitted (compact): one load-time check per regex, in the style of the existing fail-closed checks.
- Not selected: Public API / CLI (the hook's arguments and outputs for valid input are unchanged), File IO, Auth, Concurrency, Schema, Resource limits, Legacy, Release, Docs.
- Must preserve:
  - with today's `constraints.yaml`, `foo_v2.ts`, `fooV2.ts` and `wip/x.ts` are still rejected and a clean path is still accepted; every existing guardrail case passes;
  - the fallback regexes (no `constraints.yaml`, or an empty key) compile and keep working;
  - the CSS Module rule (a quoted `==` glob) and the exempt-prefix match (a literal prefix) are untouched: they use no regex;
  - the `source:` lines still print, in the same order, when both regexes compile.
- Known limit: the check proves the joined regex compiles, not that it means what the author intended.

## Impact

- `.git-hooks/check-naming.sh` (Critical Path), `scripts/test-guardrails.sh`.
