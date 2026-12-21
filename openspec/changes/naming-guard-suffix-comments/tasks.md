## 1. Inline comments on the suffix pattern lines

Risk packs:

- Config / project setup — selected: `constraints.yaml` parsing in `yaml_get`; covered by 1.1.
- Gate integrity (Critical Path `.git-hooks/`) — selected: `pnpm test:guardrails` evidence and full cross-review; covered by 1.2.
- Every other pack — not selected: no API, schema, file IO, auth, concurrency or release surface.

- [x] 1.1 Add the guardrail cases first. Each uses a `constraints.yaml` whose first `forbidden_suffixes` pattern line ends in ` # comment`:
  - write-time: `foo_v2.ts` is rejected, and the output holds the line `check-naming.sh: FORBIDDEN_SUFFIX_RE source: constraints.yaml` (red before the fix: exit 0);
  - staged: a staged `foo_v2.ts` is rejected (red before the fix: `staged paths conform.`, exit 0);
  - control, write-time: `fooV2.ts` (the second, uncommented group) is rejected, before and after the fix;
  - write-time, on a `constraints.yaml` whose first pattern line is replaced by `- "(_wip#x)$" # comment`: `a_wip#x.ts` is rejected (red before the fix: exit 0; after the fix it also fails a naive `s/#.*//`, which would cut the pattern to `(_wip`).
  - red run on the unchanged hook: the two `foo_v2.ts` cases and the `a_wip#x.ts` case FAIL, the `fooV2.ts` control passes.
- [x] 1.2 Strip a trailing inline comment in the `forbidden_suffixes` branch of `yaml_get` with the sibling branches' expression, before the trailing whitespace and the quotes are stripped. Verify: `pnpm test:guardrails` exits 0 with every case passing, the new ones included.
