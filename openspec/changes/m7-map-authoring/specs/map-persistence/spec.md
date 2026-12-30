## ADDED Requirements

### Requirement: Map layout is optional metadata

The version 1 map envelope SHALL accept only the optional field `map.layout` as the layout preference, with exact string values `LR`, `TB` or `BOTH`. An absent field SHALL mean `LR` without a migration or write on open. The strict reader and the published OpenAPI schema SHALL preserve other field constraints. A present invalid value SHALL fail validation, never silently fall back. Layout belongs to the map, not to a device, account default, node or viewport.

#### Scenario: Old and explicit directions

- **WHEN** a signed-in user opens a version 1 map without layout and another with explicit `LR`
- **THEN** both render rightward and neither open changes the stored envelope

#### Scenario: Invalid preference

- **WHEN** an otherwise valid save contains `null`, `"tb"`, a number or an unknown direction as layout, or a node carries layout
- **THEN** the route answers 400 `invalid-map` and stores neither map nor version
- **AND** a reader given such an envelope rejects it rather than rendering a partial map

### Requirement: Direction uses normal saves outside tree history

An effective direction change SHALL set the map metadata in the application layer and use the existing autosave, timestamp, binding, ordering, failure and retry rules, including the 1 MiB save limit. It SHALL neither append an undo step nor clear redo. Undo and redo of tree edits SHALL leave the layout unchanged. Selecting the effective value SHALL do nothing. A successful save SHALL round-trip the field for that owner and map through the map API, including subsequent rename and tree edits. Concurrent devices retain full-map last-write-wins.

#### Scenario: Save and reopen on another device

- **WHEN** a user switches A to `TB`, then to `BOTH` 200 ms later, with no other pending work
- **THEN** the debounced save starts 500 ms after the second switch with `BOTH`, and another browser opening A after success gets `BOTH` while map B keeps its own preference

#### Scenario: Tree history survives a preference change

- **WHEN** a user undoes a node addition, switches to `TB`, then redoes the addition
- **THEN** the node returns below its parent, one undo removes it again and `TB` remains active

#### Scenario: Failed save and retry

- **WHEN** saving a direction fails and the user selects Retry after connectivity returns
- **THEN** the chosen layout remains visible, the failure is shown until retry starts and the retried map includes the preference
