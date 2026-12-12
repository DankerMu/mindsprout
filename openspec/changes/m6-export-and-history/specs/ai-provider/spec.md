## ADDED Requirements

### Requirement: An attempt reports whether a cap dropped a node

A Generate, Grow or Import attempt that ends normally SHALL report whether it was truncated. An attempt is truncated exactly when at least one node that a validated tool call offered was dropped by one of these caps:

- **Generate:** the depth, per-parent or total bound of "Generation is bounded by truncation".
- **Import:** the depth, per-parent or total bound of "Import is bounded by truncation".
- **Grow:** the child cap of "Grow emits only validated ops on the target's children": 7 children for `expand` and `reframe`, 4 for `examples`.

A node dropped because its parent was dropped or descends from a dropped node is part of the same truncation: the attempt is truncated, and the report stays one boolean however many nodes were dropped. The calls that those requirements drop silently still emit no op and are still not invalid output.

Nothing else SHALL make an attempt truncated. In particular:

- ending because the skeleton is complete ("Model turns are bounded and stop when the skeleton is complete") is not truncation;
- reaching the model-turn limit, 4 turns for Generate ("Model turns are bounded and stop when the skeleton is complete") and 8 for Import ("Import runs until the model stops"), is not truncation;
- a Grow call ignored because an earlier call of the turn was accepted ("Grow emits only validated ops on the target's children") is not truncation, whatever it offered;
- `condense` has no cap and is never truncated.

The report is the assembler's: the component that applies the caps records it, for Generate and Import and for Grow alike. It SHALL NOT be an event of the provider port: "The provider port streams events" keeps its four kinds, and no adapter produces or forwards the report.

The report belongs to one attempt. A request that was retried ("Failed attempts retry once only before the first op") SHALL carry the report of the attempt that completed it. A request that ends with an error or is aborted reports nothing.

Reporting SHALL NOT change which ops an attempt emits, and SHALL NOT turn a dropped node into invalid output. Chat and Summary attempts SHALL report nothing.

#### Scenario: Per-parent overflow is reported

- **WHEN** a Generate model gives the root 9 children across its calls and the attempt ends normally
- **THEN** only the first 7 are emitted and the attempt reports truncation

#### Scenario: Depth bound is reported

- **WHEN** a Generate model adds children under a node two levels below the root and the attempt ends normally
- **THEN** that call emits no op and the attempt reports truncation

#### Scenario: Total bound is reported

- **WHEN** a generation's bounds are configured with a total of 5, the model offers 8 nodes and the attempt ends normally
- **THEN** only the first 5 nodes are emitted and the attempt reports truncation

#### Scenario: Children of a dropped node add nothing new

- **WHEN** the model's 8th root child `h` was dropped and the model then adds children under `h`
- **THEN** that call emits no op, is not invalid output, and the attempt reports truncation exactly as it would without that call

#### Scenario: Output within the bounds

- **WHEN** a Generate model gives the root 4 children and each of them 3 children
- **THEN** the attempt emits 5 ops and reports no truncation

#### Scenario: A complete skeleton is not truncation

- **WHEN** a Generate attempt ends after its second turn because every first-level node has a child, and no offered node was dropped
- **THEN** no third turn is requested and the attempt reports no truncation

#### Scenario: The turn limit is not truncation

- **WHEN** a Generate model keeps calling tools in every turn, each call within the bounds, so that no fifth turn is requested
- **THEN** the generation completes with the ops emitted so far and the attempt reports no truncation

#### Scenario: The import turn limit is not truncation

- **WHEN** an Import model keeps calling tools in every turn, each call within the bounds, so that no ninth turn is requested
- **THEN** the import completes with the ops emitted so far and the attempt reports no truncation

#### Scenario: Import overflow is reported

- **WHEN** an Import model gives one parent 12 children across its calls and the attempt ends normally
- **THEN** only the first 10 are emitted and the attempt reports truncation

#### Scenario: Existing children do not truncate an import

- **WHEN** a node-scope Import targets a node that already has 10 children and the model adds 10 children under `root`
- **THEN** all 10 are emitted and the attempt reports no truncation

#### Scenario: Expand over its cap is reported

- **WHEN** the model's expand call offers 9 children
- **THEN** one `add_children` op carries the first 7 and the attempt reports truncation

#### Scenario: Examples over their cap are reported

- **WHEN** the model's examples call offers 6 children
- **THEN** one `add_children` op carries the first 4 and the attempt reports truncation

#### Scenario: Reframe over its cap is reported

- **WHEN** the model's reframe call offers 9 children
- **THEN** one `replace_children` op carries the first 7 and the attempt reports truncation

#### Scenario: Expand at its cap

- **WHEN** the model's expand call offers exactly 7 children
- **THEN** one `add_children` op carries all 7 and the attempt reports no truncation

#### Scenario: An ignored Grow call is not truncation

- **WHEN** the model's expand turn delivers a first call that offers 3 children and a second call that offers 9
- **THEN** only the first call's op is emitted, with its 3 children, and the attempt reports no truncation

#### Scenario: The report is not a port event

- **WHEN** a Generate attempt drops the root's 8th child and ends normally
- **THEN** the attempt yields no event of a kind other than `op`, `usage` and `activity`, and the assembler reports truncation

#### Scenario: Condense is never truncated

- **WHEN** a condense call keeps `c1` unchanged out of the target's nine children
- **THEN** the attempt emits 8 `delete_node` ops and reports no truncation

#### Scenario: The completing attempt decides

- **WHEN** a Generate request's first attempt is invalid output before any op, and its second attempt gives the root 9 children and ends normally
- **THEN** the request emits the second attempt's ops and reports truncation

#### Scenario: A failed request reports nothing

- **WHEN** a Generate attempt drops the root's 8th child and then fails with a transport error after its first op
- **THEN** the request ends with `provider-error` and carries no truncation report

### Requirement: The mock provider has one script that exceeds a cap

For Generate, the reserved topic `mock:over-cap` SHALL select a script whose model gives one parent more than the 7 children that the per-parent bound of "Generation is bounded by truncation" admits. It is selected as the reserved topics of "Mock provider is deterministic" are: by the topic's exact value.

- The script SHALL go through the same validation, id replacement and bounds as real providers. The bound SHALL drop the excess; the script SHALL NOT trim its own output.
- The attempt SHALL emit at least one op, SHALL end normally, and SHALL report truncation ("An attempt reports whether a cap dropped a node").
- The same topic SHALL produce the same op sequence on every run, with fresh ids.

This is the mock's only cap-exceeding script. Grow and Import SHALL have none: no reserved target text, subject or pasted line makes a mock Grow or Import exceed a cap ("Mock Grow scripts are deterministic", "Mock Import, Chat and Summary scripts are deterministic"). Every other mock script, of any task, SHALL stay within the caps of its task and SHALL report no truncation.

#### Scenario: Cap-exceeding script

- **WHEN** the mock provider generates for `mock:over-cap`
- **THEN** the model's calls give one parent more than 7 children, the attempt emits at least one op, that parent has exactly 7 emitted children, and the attempt ends normally reporting truncation

#### Scenario: Mock Grow and Import stay within their caps

- **WHEN** the mock provider runs `expand` on a target whose text is `mock:over-cap`, and imports a text whose first line is `mock:over-cap`
- **THEN** each runs its default script, and neither attempt reports truncation

#### Scenario: Deterministic over-cap script

- **WHEN** the mock provider generates for `mock:over-cap` twice
- **THEN** both runs emit the same number of ops with identical texts and structure, and different ids

#### Scenario: Ordinary topic is not truncated

- **WHEN** the mock provider generates for topic `学习 TypeScript`
- **THEN** the attempt emits 5 ops (16 nodes) and reports no truncation
