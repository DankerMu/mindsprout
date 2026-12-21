## Why

`.git-hooks/check-naming.sh` reads `code_canonicality.forbidden_suffixes.patterns` from `constraints.yaml` without stripping a trailing inline comment (#884). The `yaml_get` branch strips the line's trailing whitespace and then one quote at each end. With ` # comment` after a pattern line, the closing quote and the `$` anchor are no longer at the end. The parsed pattern becomes `(…|_save)$" # comment`, the hook's `pat="${pat%\$}"` strips nothing, and that pattern group never matches.

Reproduced on `main` (`5fa6985`) with `constraints.yaml:89` commented: `foo_v2.ts` exits 0 both in write-time and in staged mode. The hook still prints `FORBIDDEN_SUFFIX_RE source: constraints.yaml`. `fooV2.ts`, whose group sits on an uncommented line, is still rejected. Both the write-time hook and pre-commit share `FORBIDDEN_SUFFIX_RE`, so both are bypassed. AGENTS.md asks for an inline comment on every non-default configuration value, which makes this edit likely. The `css_modules` branch (#858) and the `scratchpad_directories` branch (#859) already strip the comment.

## What Changes

- The `forbidden_suffixes` branch of `yaml_get` strips a trailing inline comment with the expression the other two branches use, `s/(^|[[:space:]]+)#.*$//`. The strip runs after the list marker is removed and before the trailing whitespace and the quotes are stripped.
- `scripts/test-guardrails.sh` gains cases, next to case (l), on a `constraints.yaml` whose first pattern line ends in an inline comment. On that file, `foo_v2.ts` is rejected in write-time and in staged mode, the hook reports `FORBIDDEN_SUFFIX_RE source: constraints.yaml`, and `fooV2.ts` is still rejected. `DEFAULT_FORBIDDEN_SUFFIX_RE` covers the same suffixes, so a rejection alone cannot tell a parsed pattern from a fallback; the source line does, and the case that rejects `foo_v2.ts` asserts it.

## Fixture

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent (issue-scribe issue). Override of the expanded triggers "parser/reader" and "shared entrypoint": the change only widens the input `yaml_get` accepts (a trailing comment), keeps the file format and the parsed value of every uncommented line, and both callers (`.husky/pre-commit`, `.claude/hooks/pre-write-naming.sh`) run the same `check-naming.sh` path the guardrail cases execute
Blast radius: a whole suffix group silently stops being enforced at commit and at write time
Selected risk packs: Config / project setup (constraints.yaml parsing); gate integrity (Critical Path .git-hooks/)
Evidence floor: the foo_v2.ts cases (write-time with the source line, staged) and the #-in-token case red on the unchanged hook, green after; the fooV2.ts control green before and after; pnpm test:guardrails passes
```

- `design.md` is omitted (compact): one sed expression reused from the sibling branches.
- Must preserve:
  - every existing naming-guard scenario, the uncommented baseline included;
  - a pattern line that is only a comment is already skipped (`grep -E '^[[:space:]]*-'` drops it);
  - a `#` inside a pattern token is kept, because the strip needs whitespace (or the start of the value) before `#`: a pattern line `- "(_wip#x)$" # comment` still rejects `a_wip#x.ts`;
  - the `scratchpad_directories` and `css_modules` branches unchanged.
- Known limit: a quoted pattern holding whitespace before `#` is cut at that whitespace. No current pattern holds whitespace or `#`. The two sibling branches have the same limit.

## Impact

- `.git-hooks/check-naming.sh` (Critical Path), `scripts/test-guardrails.sh`.
- Out of scope: the fail-closed alternative of #884 (refusing a parsed pattern that still holds a quote or whitespace).
