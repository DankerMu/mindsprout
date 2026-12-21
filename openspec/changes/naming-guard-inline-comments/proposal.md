## Why

`.git-hooks/check-naming.sh` reads `code_canonicality.scratchpad_directories.paths` and `exempt_prefixes` from `constraints.yaml`. It does not strip a trailing inline comment (#859). `flow_list_words` removes every quote, and it strips `]` only at the end of the line, which the comment now occupies. So with ` # comment` after `paths: [...]`:

- the words are `tmp … archive wip] # comment`;
- `SCRATCH_DIR_RE` becomes `(…|archive|wip]|#|comment)`;
- `src/wip/x.ts` silently passes the guard, which is a bypass, while the source line still names `constraints.yaml`;
- `comment/` and `#/` are wrongly rejected as scratch directories, which is a false positive.

For `exempt_prefixes`, the same comment makes the first word `openspec/changes/archive/]`. That fails the trailing-slash check, so the guard exits 2 for every path. It breaks loudly, not silently.

AGENTS.md asks for an inline comment on every non-default configuration value, so that edit is likely. The `css_modules` branch already strips the comment (#858).

## What Changes

- The `scratchpad_directories` branch of `yaml_get` strips a trailing inline comment with the same expression the `css_modules` branch uses, `s/(^|[[:space:]]+)#.*$//`. The comment goes before the list is split. A value that is only a comment becomes empty: `paths` then falls back to the hook's defaults, and `exempt_prefixes` exempts nothing, which is the existing rule for an empty value.
- `scripts/test-guardrails.sh` gains cases on a `constraints.yaml` whose list line ends in an inline comment:
  - `paths`: `wip/x` is still rejected, and `comment/x` is not rejected;
  - `exempt_prefixes`: the OpenSpec archive path is still exempt, not refused with exit 2.

## Fixture

- Level: compact. One sed expression in a Critical Path hook plus guardrail cases. There is no new behaviour, only the existing rules under one more input shape.
- Risk packs: gate integrity (Critical Path `.git-hooks/`; `pnpm test:guardrails` evidence).
- Must preserve:
  - every existing naming-guard scenario;
  - the fail-closed checks on exempt prefixes: `/abs/ #x` and `no-slash #/` still exit 2;
  - a `#` inside a token is kept (for example `"a#b/"` or `"#wip"`), because the strip needs whitespace before `#`;
  - the `forbidden_suffixes` and `css_modules` branches unchanged.
- Evidence: each new case is red on the current hook and green after the fix; `pnpm test:guardrails` passes.
- Known limit: a quoted entry holding a space before `#` (`"a/ #b"`) is cut at the space. Entries with spaces are already unsupported, because `flow_list_words` splits on whitespace.

## Impact

- `.git-hooks/check-naming.sh` (Critical Path), `scripts/test-guardrails.sh`.
- Out of scope, confirmed and filed separately: the `forbidden_suffixes` list items have the same gap. `- "(…)$" # comment` keeps the `$` mid-regex, so that pattern line never matches and its suffix group silently stops being enforced.
