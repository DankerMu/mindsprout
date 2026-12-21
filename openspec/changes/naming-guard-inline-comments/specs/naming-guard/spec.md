## ADDED Requirements

### Requirement: Inline comments in constraints.yaml do not change the scratchpad lists

The naming guard SHALL read `code_canonicality.scratchpad_directories.paths` and `exempt_prefixes` the same way whether or not the line ends in an inline comment.

#### Scenario: Scratch path with a commented paths line

- **WHEN** the `paths` line of `constraints.yaml` ends in ` # comment` and a path under `wip/` is checked
- **THEN** the guard rejects it as a scratchpad directory

#### Scenario: The comment's words are not scratch directories

- **WHEN** the `paths` line of `constraints.yaml` ends in ` # comment` and a path under `comment/` is checked
- **THEN** the guard does not reject it as a scratchpad directory

#### Scenario: Archive path with a commented exempt_prefixes line

- **WHEN** the `exempt_prefixes` line of `constraints.yaml` ends in ` # comment` and a path under `openspec/changes/archive/` is checked
- **THEN** the guard exempts it as before
