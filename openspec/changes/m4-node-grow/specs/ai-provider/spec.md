## ADDED Requirements

### Requirement: Grow sees the whole map as an outline

For a Grow request, the model's only user turn SHALL be an outline of the whole map:

- **Title.** The map title comes first.
- **Nodes.** Every node's text follows, one line per node. Indentation shows depth. The primary tree comes first, then each floating tree.
- **Target.** The target node SHALL be marked.
- **Aliases.** The target's direct children SHALL be labelled `c1`, `c2`, and so on, in order. These aliases SHALL be the only node identifiers the model sees.
- **Excluded data.** The outline SHALL NOT contain notes, colours, collapsed flags, positions or node ids.
- **No truncation.** No text SHALL be truncated and no node SHALL be omitted.

#### Scenario: Outline content

- **WHEN** a Grow request is built for target T with children X and Y in a map that also has a floating root F
- **THEN** the user turn contains the title, every node's text including F's tree, T's marker, and `c1` for X and `c2` for Y. It contains no node id and no note.

### Requirement: Grow emits only validated ops on the target's children

A Grow attempt SHALL use the first tool call that passes validation. It SHALL drop any later call of the same turn silently. An attempt without an accepted call SHALL be invalid output. Invalid output SHALL be rejected, never repaired. Each action SHALL emit only these ops, all of which pass the TreeOp schema:

- **`expand`:** one `add_children` on the target without an index. It carries the call's first 7 children, each with non-empty text and a fresh server id.
- **`examples`:** the same, with at most the first 4 children.
- **`reframe`:** one `replace_children` on the target, carrying the call's first 7 children, each with non-empty text and a fresh server id.
- **`condense`:** for each kept child whose given text differs from its current text, one `update_node` setting that text, in child order. Then one `delete_node` for each child that was not kept, in child order. A call that keeps every child with unchanged text SHALL emit no op and SHALL end the attempt normally.

For `condense`, a call SHALL be invalid output in any of these cases:

- it keeps no child;
- it names an alias that is not one of the target's children;
- it names the same alias twice;
- it gives empty text.

#### Scenario: Expand truncates at seven

- **WHEN** the model's expand call offers 9 children
- **THEN** one `add_children` op on the target carries the first 7, all with fresh ids

#### Scenario: Examples truncate at four

- **WHEN** the model's examples call offers 6 children
- **THEN** one `add_children` op carries the first 4

#### Scenario: Second call dropped

- **WHEN** the model makes two valid expand calls in its turn
- **THEN** only the first call's op is emitted

#### Scenario: Condense ops

- **WHEN** the target has children c1, c2 and c3, and the model keeps c1 with new text and c3 unchanged
- **THEN** the attempt emits `update_node` on c1's id, then `delete_node` on c2's id, and nothing else

#### Scenario: Condense with an unknown alias

- **WHEN** the model's condense call keeps `c9` for a target with three children
- **THEN** the call is invalid output

#### Scenario: Condense keeps everything

- **WHEN** the model keeps every child without new text
- **THEN** the attempt emits no op and ends normally, without retry

#### Scenario: No tool call

- **WHEN** a Grow attempt ends without any tool call
- **THEN** the attempt is invalid output and is retried once under the existing retry rule

### Requirement: A Grow attempt is one model turn

A Grow attempt SHALL request exactly one model turn and SHALL NOT acknowledge tool calls or request another turn. Each turn SHALL cap model output at 8000 tokens. The retry rule, total time limit, abort handling and provider resolution SHALL be the same as for Generate. A Claude-protocol request SHALL use effort `low` for Grow; Generate keeps `medium`.

#### Scenario: One request per attempt

- **WHEN** a mock-transport Grow attempt's turn ends with tool use
- **THEN** exactly one provider request was sent for that attempt

#### Scenario: Grow effort

- **WHEN** the Claude adapter builds a Grow request
- **THEN** the request carries `output_config.effort` `low`

### Requirement: Grow instructions state one contract per action

Each action SHALL have one fixed instruction that never varies between requests. Every Grow instruction SHALL state all of the following:

- change the map only through the tool;
- call it exactly once;
- each child is a short phrase of at most 40 characters, with no paragraphs;
- write in the language of the map;
- do not repeat a node that already exists in the outline.

Each instruction SHALL also state its action's content rule:

- **expand:** 3–7 mutually exclusive children that break down the target.
- **reframe:** 3–7 children along a different dimension from the target's current children.
- **condense:** keep the essential children, drop redundant or overlapping ones, optionally shorten kept texts, and refer to children only by alias.
- **examples:** 2–4 concrete examples of the target.

Real adapters SHALL send the identical instruction and tool definition for the same action.

#### Scenario: Instruction content

- **WHEN** each Grow instruction is inspected
- **THEN** it states the shared constraints and its action's content rule

#### Scenario: Same instruction for real adapters

- **WHEN** the Claude and OpenAI-compatible adapters build a `reframe` request for the same outline
- **THEN** both carry the identical instruction and tool schema, and the outline appears only in the user turn

### Requirement: Mock Grow scripts are deterministic

The mock provider SHALL produce the same Grow ops for the same action and target, with fresh ids each run, through the same validation and id replacement as real providers. Its scripts SHALL be:

- **expand:** 3 children `展开 1` to `展开 3`.
- **examples:** 2 children `例子 1` and `例子 2`.
- **reframe:** 3 children `角度 1` to `角度 3`.
- **condense:** keep `c1` with the text `精简 1` and drop every other child.

A target whose text is one of these reserved values SHALL override the script:

- `mock:invalid-first`: invalid output on every attempt.
- `mock:refused`: a refusal.
- `mock:error-after-1`: one op, then a transport error.
- `mock:keep-all`: condense keeps every child unchanged.

#### Scenario: Deterministic expand

- **WHEN** the mock expands the same target twice
- **THEN** both runs emit one `add_children` op with the texts `展开 1` to `展开 3` and different ids

#### Scenario: Scripted error after one op

- **WHEN** the mock runs `expand` on a target whose text is `mock:error-after-1`
- **THEN** exactly one op is emitted before a `provider-error`

## MODIFIED Requirements

### Requirement: Errors never leak provider detail or user input

Errors exposed beyond the server SHALL carry only an error code from `timeout`, `provider-error`, `invalid-output` or `refused`, with a fixed diagnostic message per code. They SHALL never contain any of the following:

- provider response bodies;
- keys or base URLs;
- the user's topic;
- the map title or node texts.

Logs SHALL record, for each Generate or Grow request:

- the AI mode (`generate` or `grow`);
- the provider source (`platform` or `user`);
- the provider and model;
- the attempt count and op count;
- the duration and outcome.

Logs SHALL NOT contain the topic text, the map title, node texts, keys or base URLs.

#### Scenario: Provider HTTP error body withheld

- **WHEN** the provider answers an HTTP error whose body contains the key and a request id
- **THEN** the surfaced error is `provider-error` with its fixed message, and no log entry contains the body, the key or the topic

#### Scenario: User configuration logged by source only

- **WHEN** a generation uses a user configuration with base URL `https://llm.example.test/v1`
- **THEN** its log entry carries `source: "user"`, the protocol and the model, and no log entry contains the base URL or the key

#### Scenario: Grow logged without map text

- **WHEN** a Grow request on a map titled `私密计划` completes
- **THEN** its log entry carries `mode: "grow"`, and no log entry contains `私密计划` or any node text

### Requirement: Every adapter honours the same provider contract

The Claude, OpenAI-compatible and mock adapters SHALL each satisfy every requirement of this capability under the same tests, for Generate and for every Grow action. For each request, real adapters SHALL send the instruction and tool definition of that mode and action, with the request's content (the topic, or the outline) only in the user turn.

#### Scenario: Same contract for every adapter

- **WHEN** the shared provider contract tests run against each adapter with that adapter's wire fixtures
- **THEN** all three pass the same op-validity, fresh-id, turn-loop and abort checks

#### Scenario: Same Grow contract for every adapter

- **WHEN** the shared contract tests run each Grow action against each adapter
- **THEN** all three emit the same ops for the same tool input and send one request per attempt

#### Scenario: Same instruction for real adapters

- **WHEN** the Claude and OpenAI-compatible adapters build their first request for the same topic
- **THEN** both carry the identical instruction text and tool schema, and the topic appears only in the user turn
