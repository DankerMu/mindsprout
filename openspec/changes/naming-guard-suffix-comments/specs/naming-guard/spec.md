## ADDED Requirements

### Requirement: Inline comments in constraints.yaml do not change the suffix patterns

The naming guard SHALL read each `code_canonicality.forbidden_suffixes.patterns` line the same way whether or not the line ends in an inline comment.

#### Scenario: Forbidden suffix with a commented pattern line

- **WHEN** the first `forbidden_suffixes` pattern line of `constraints.yaml` ends in ` # comment` and `foo_v2.ts` is checked at write time or staged
- **THEN** the guard rejects it as a forbidden suffix

#### Scenario: An uncommented pattern line is unaffected

- **WHEN** the first `forbidden_suffixes` pattern line of `constraints.yaml` ends in ` # comment` and `fooV2.ts` is checked at write time
- **THEN** the guard rejects it as a forbidden suffix
