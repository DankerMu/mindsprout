## ADDED Requirements

### Requirement: A naming-guard regex that does not compile fails closed

The naming guard SHALL exit 2 with a message naming the regex when the joined `FORBIDDEN_SUFFIX_RE` or `SCRATCH_DIR_RE` built from `constraints.yaml` does not compile, before it checks any path. It SHALL NOT accept a path because its regex failed to compile.

#### Scenario: Unbalanced forbidden-suffix pattern

- **WHEN** the first `forbidden_suffixes` pattern of `constraints.yaml` has an unbalanced parenthesis and `foo_v2.ts` is checked at write time or staged
- **THEN** the guard exits 2 with `invalid FORBIDDEN_SUFFIX_RE` and prints no `FORBIDDEN_SUFFIX_RE source:` line

#### Scenario: Uncompilable scratchpad path entry

- **WHEN** `scratchpad_directories.paths` of `constraints.yaml` is `["(tmp", "wip"]` and `wip/x.ts` is checked at write time
- **THEN** the guard exits 2 with `invalid SCRATCH_DIR_RE`
