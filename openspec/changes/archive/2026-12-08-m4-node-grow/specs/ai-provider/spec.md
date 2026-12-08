## ADDED Requirements

### Requirement: Grow sees the whole map as an outline

For a Grow request, the model's only user turn SHALL be an outline of the whole map, built as follows:

- **Title and legend.** The outline starts with the map title and a one-line legend.
- **Nodes.** Every node's text follows, one line per node in depth-first order. Each line starts with the node's depth as a decimal number. The primary tree comes first, then each floating tree.
- **Target.** The target node SHALL be marked.
- **Aliases.** The target's direct children SHALL be labelled `c1`, `c2`, and so on, in order. These aliases SHALL be the only node identifiers the model sees.

The outline SHALL NOT contain notes, colours, collapsed flags, positions or node ids. No text SHALL be truncated and no node SHALL be omitted. Each line's prefix SHALL NOT grow with depth beyond the digits of the depth number, so the outline's size is linear in the request's size.

#### Scenario: Outline content

- **WHEN** a Grow request is built for target T with children X and Y, in a map that also has a floating root F
- **THEN** the user turn contains:
  - the title;
  - every node's text, including F's tree;
  - T's marker;
  - `c1` for X and `c2` for Y;
- **AND** it contains no node id and no note.

#### Scenario: Deep chain renders linearly

- **WHEN** the outline is rendered for a valid chain of 20000 nodes, each with a one-character text
- **THEN** rendering completes without a stack error
- **AND** the outline is shorter than 20000 × 16 characters.

### Requirement: Grow emits only validated ops on the target's children

A Grow attempt SHALL judge only the first tool call its model turn delivers. Validation follows these rules:

- If that call is invalid, the attempt SHALL be invalid output.
- Once a call is accepted, every later call of the turn SHALL be ignored without being validated.
- A later call that the adapter cannot deliver as a complete tool input SHALL still make the attempt invalid output, as it does for Generate. This covers an unfinished or unparseable call and an unknown tool name.
- An attempt without any tool call SHALL be invalid output.
- Invalid output SHALL be rejected, never repaired.

Each action SHALL emit only the following ops, all of which pass the TreeOp schema:

- **`expand`:** one `add_children` on the target, without an index. It carries the call's first 7 children, each with non-empty text and a fresh server id.
- **`examples`:** the same, with at most the first 4 children.
- **`reframe`:** one `replace_children` on the target. It carries the call's first 7 children, each with non-empty text and a fresh server id.
- **`condense`:** for each kept child whose given text differs from its current text, one `update_node` setting that text, in child order. Then one `delete_node` for each child that was not kept, in child order.
  - A call that keeps every child with unchanged text SHALL emit no op and SHALL end the attempt normally.
  - A call SHALL be invalid output if it keeps no child, names an alias that is not one of the target's children, names the same alias twice, or gives empty text.

The instructions' child counts (3–7, and 2–4 for examples) are targets for the model. The server SHALL accept any call with at least one child.

#### Scenario: Expand truncates at seven

- **WHEN** the model's expand call offers 9 children
- **THEN** one `add_children` op on the target carries the first 7, all with fresh ids

#### Scenario: Examples truncate at four

- **WHEN** the model's examples call offers 6 children
- **THEN** one `add_children` op carries the first 4

#### Scenario: Short answer accepted

- **WHEN** the model's expand call offers one child
- **THEN** one `add_children` op carries that child and the attempt ends normally

#### Scenario: Second call ignored

- **WHEN** the model makes a valid expand call followed by a second call with an unknown field
- **THEN** only the first call's op is emitted and the attempt ends normally

#### Scenario: Invalid first call

- **WHEN** the model's first condense call keeps `c9` and its second call is valid
- **THEN** the attempt is invalid output and is retried once under the existing retry rule

#### Scenario: Unfinished later call

- **WHEN** an OpenAI-compatible turn holds a valid expand call followed by a call whose arguments are truncated JSON
- **THEN** the attempt is invalid output, no op is emitted, and the attempt is retried once

#### Scenario: Condense ops

- **WHEN** the target has children c1, c2 and c3, and the model keeps c1 with new text and c3 unchanged
- **THEN** the attempt emits `update_node` on c1's id, then `delete_node` on c2's id, and nothing else

#### Scenario: Condense keeps everything

- **WHEN** the model keeps every child without new text
- **THEN** the attempt emits no op and ends normally, without retry

#### Scenario: No tool call

- **WHEN** a Grow attempt ends without any tool call
- **THEN** the attempt is invalid output and is retried once under the existing retry rule

### Requirement: A Grow attempt is one model turn

A Grow attempt SHALL request exactly one model turn. It SHALL NOT acknowledge tool calls or request another turn. Each turn SHALL cap model output at 8000 tokens.

The following SHALL be the same as for Generate:

- the retry rule;
- the total time limit;
- abort handling;
- provider resolution;
- the user-endpoint response bound.

A Claude-protocol request SHALL use effort `low` for Grow; Generate keeps `medium`.

#### Scenario: One request per attempt

- **WHEN** a mock-transport Grow attempt's turn ends with tool use
- **THEN** exactly one provider request was sent for that attempt

#### Scenario: Grow effort

- **WHEN** the Claude adapter builds a Grow request
- **THEN** the request carries `output_config.effort` `low`

#### Scenario: Grow time limit

- **WHEN** a provider has not finished a Grow attempt 120 seconds after the request started
- **THEN** the provider call is aborted, and the request ends with `timeout`

### Requirement: Grow instructions state one contract per action

Each action SHALL have one fixed instruction that never varies between requests. Every Grow instruction SHALL state all of the following:

- change the map only through the tool;
- call it exactly once;
- each child is a short phrase of at most 40 characters, with no paragraphs;
- write in the language of the map;
- do not repeat a node that already exists in the outline;
- how to read the outline.

Each instruction SHALL also state its action's content rule:

- **expand:** 3–7 mutually exclusive children that break down the target.
- **reframe:** 3–7 children along a different dimension from the target's current children.
- **condense:** keep the essential children, drop redundant or overlapping ones, optionally shorten kept texts, and refer to children only by alias.
- **examples:** 2–4 concrete examples of the target.

Real adapters SHALL send the identical instruction and tool definition for the same action.

#### Scenario: Grow instruction content

- **WHEN** each Grow instruction is inspected
- **THEN** it states the shared constraints and its action's content rule

#### Scenario: Same Grow instruction for real adapters

- **WHEN** the Claude and OpenAI-compatible adapters build a `reframe` request for the same outline
- **THEN** both carry the identical instruction and tool schema, and the outline appears only in the user turn

### Requirement: Mock Grow scripts are deterministic

For the same action and target, the mock provider SHALL produce the same Grow ops, with fresh ids each run. The ops SHALL pass through the same validation and id replacement as real providers. The scripts SHALL be:

- **expand:** 3 children, `展开 1` to `展开 3`.
- **examples:** 2 children, `例子 1` and `例子 2`.
- **reframe:** 3 children, `角度 1` to `角度 3`.
- **condense:** keep `c1` with the text `精简 1`, and drop every other child.

When the target's text is one of these reserved values, it SHALL override the script:

- `mock:invalid-first`: invalid output on every attempt.
- `mock:refused`: a refusal.
- `mock:error-after-1`: a transport error follows the call. Expand, examples and reframe emit exactly one op first. For condense, every other child is kept unchanged: when c1 differs from `精简 1`, exactly one `update_node` sets it to `精简 1` first; when c1 is already `精简 1`, no op is emitted and the transport error follows the ordinary pre-first-op retry rule.
- `mock:keep-all`: condense keeps every child unchanged.

#### Scenario: Deterministic expand

- **WHEN** the mock expands the same target twice
- **THEN** both runs emit one `add_children` op with the texts `展开 1` to `展开 3` and different ids

#### Scenario: Scripted error after one op

- **WHEN** the mock runs `expand` or `condense` on a target whose text is `mock:error-after-1`, and condense c1 differs from `精简 1`
- **THEN** exactly one op is emitted before a `provider-error`

#### Scenario: Scripted error with unchanged condense text

- **WHEN** the mock runs `condense` on `mock:error-after-1` and c1 is already `精简 1`
- **THEN** no op is emitted and the transport error follows the ordinary pre-first-op retry rule before the terminal `provider-error`

## MODIFIED Requirements

### Requirement: Generation emits only validated add_children ops with fresh ids

A Generate attempt SHALL emit only `add_children` TreeOps without an index, for a topic and the map's primary root id. Each op SHALL target either the primary root or a node emitted earlier in the same attempt. Each op SHALL carry at least one child. Every child SHALL have non-empty text and an id freshly generated by the server, never an id chosen by the model. Every emitted op SHALL pass the TreeOp schema. Invalid model output SHALL be rejected, never repaired.

#### Scenario: Model temporary ids are replaced

- **WHEN** the model calls the tool with parent `root` and children `a` and `b`, then with parent `a`
- **THEN** the first op targets the primary root id, the second op targets the server id that replaced `a`, and no emitted id equals `a` or `b`

#### Scenario: Unknown parent is invalid output

- **WHEN** the model references a parent id that it never introduced
- **THEN** the call is rejected as invalid output

#### Scenario: Duplicate temporary id is invalid output

- **WHEN** the model reuses a temporary id it already introduced, whether that id was emitted or dropped
- **THEN** the call is rejected as invalid output

#### Scenario: Malformed tool input is invalid output

- **WHEN** a tool input has an unknown field, an empty children list, empty text or unparseable JSON
- **THEN** it is rejected as invalid output

#### Scenario: Refusal that cuts a tool input

- **WHEN** the model's turn ends with a refusal while a tool input is unfinished
- **THEN** the attempt is a refusal, not invalid output, and is not retried

#### Scenario: No tool call is invalid output

- **WHEN** a model attempt ends normally without any tool call
- **THEN** the attempt is treated as invalid output

### Requirement: Generation is bounded by truncation

A Generate attempt SHALL emit nodes within these bounds:

- at most two levels below the primary root;
- at most 7 children per parent, counted across calls;
- at most 60 nodes in total.

Children beyond a bound SHALL be dropped, not rejected. A call SHALL be dropped silently when its parent was dropped or descends from a dropped node. A call left with no children SHALL emit no op.

#### Scenario: Third level dropped

- **WHEN** the model adds children under a node two levels below the root
- **THEN** that call emits no op and the generation continues

#### Scenario: Per-parent overflow truncated

- **WHEN** the model gives the root 9 children across its calls
- **THEN** only the first 7 are emitted

#### Scenario: Children of a truncated node dropped

- **WHEN** the model's 8th root child `h` was dropped and the model then adds children under `h`
- **THEN** that call emits no op and the generation completes normally

#### Scenario: Total bound

- **WHEN** a generation's bounds are configured with a total of 5 and the model offers 8 nodes
- **THEN** only the first 5 nodes are emitted

### Requirement: Model turns are bounded and stop when the skeleton is complete

A Generate attempt SHALL answer each turn's tool calls with acknowledgements and continue for at most 4 model turns. It SHALL end without requesting another turn in either of these cases:

- the model ends its turn naturally;
- at the end of a turn, every emitted first-level node has received at least one child.

Each turn SHALL cap model output at 8000 tokens.

#### Scenario: Two-turn skeleton

- **WHEN** the model adds first-level children in turn 1 and children for each of them in turn 2
- **THEN** ops from both turns are emitted and no third turn is requested

#### Scenario: Turn limit

- **WHEN** the model keeps calling tools in every turn
- **THEN** no fifth turn is requested and the generation completes with the ops emitted so far

### Requirement: Prompt states one unified contract

The unified Generate instruction SHALL ask the model for all of the following:

- two levels below the root, with 3–7 children per parent;
- each child at most 40 characters, without paragraphs;
- mutually exclusive siblings;
- output language following the topic;
- changes only through the tool, one parent per call, with temporary ids and `root` for the primary root;
- the root call first, then every first-level call in one turn.

#### Scenario: Instruction content

- **WHEN** the Generate instruction text is inspected
- **THEN** it states each constraint listed in this requirement

### Requirement: Mock provider is deterministic

For Generate, the mock provider SHALL produce the same op sequence for the same topic. For an ordinary topic, that sequence SHALL be one op adding 4 first-level children, followed by one op of 3 children under each. It SHALL go through the same validation and id replacement as real providers. These reserved topics SHALL behave as follows:

- `mock:error-after-2` SHALL fail with a transport error after two ops.
- `mock:invalid-first` SHALL produce invalid output on every attempt.
- `mock:refused` SHALL refuse.

#### Scenario: Deterministic skeleton

- **WHEN** the mock provider generates for topic `学习 TypeScript` twice
- **THEN** both runs emit 5 ops (16 nodes) with identical texts and structure, and different ids

#### Scenario: Scripted mid-stream error

- **WHEN** the mock provider generates for `mock:error-after-2`
- **THEN** exactly two ops (7 nodes) are emitted before a `provider-error`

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
- the attempt count and the op count;
- the duration and the outcome.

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

The Claude, OpenAI-compatible and mock adapters SHALL each satisfy, under the same tests, every requirement of this capability that applies to the request's mode: Generate, or each Grow action. For each request, real adapters SHALL send the instruction and tool definition of that mode and action. The request's content, meaning the topic or the outline, SHALL appear only in the user turn.

#### Scenario: Same contract for every adapter

- **WHEN** the shared provider contract tests run against each adapter with that adapter's wire fixtures
- **THEN** all three pass the same op-validity, fresh-id, turn-loop and abort checks

#### Scenario: Same Grow contract for every adapter

- **WHEN** the shared contract tests run each Grow action against each adapter
- **THEN** all three emit the same ops for the same tool input and send one request per attempt

#### Scenario: Same instruction for real adapters

- **WHEN** the Claude and OpenAI-compatible adapters build their first request for the same topic
- **THEN** both carry the identical instruction text and tool schema, and the topic appears only in the user turn

### Requirement: User endpoint responses are byte-bounded

Every response from a user-selected endpoint SHALL pass through a per-response byte bound before the SDK consumes it. The limits SHALL be:

- 8 MiB for a successful 2xx Generate or Grow response;
- the existing 64 KiB for every non-2xx Generate or Grow response and for every connection-probe response.

The bound SHALL work as follows:

- Both declared and streamed bytes SHALL be checked, without pre-buffering the body.
- Within the limit, chunks SHALL be forwarded incrementally.
- On overflow, the original body SHALL be cancelled. The request SHALL surface the existing fixed `provider-error`, with no platform fallback.

Platform-provider responses are unchanged.

#### Scenario: Normal successful stream remains incremental

- **WHEN** a user endpoint streams a successful generation body larger than 64 KiB but within 8 MiB
- **THEN** its first valid op can be emitted before the full body arrives, and generation completes normally

#### Scenario: Unterminated successful stream exceeds the limit

- **WHEN** either user protocol returns 2xx `text/event-stream` and continuously writes more than 8 MiB without a newline
- **THEN** generation ends with the fixed `provider-error`, the original body is cancelled and the platform provider is never called

#### Scenario: Declared generation response is oversized

- **WHEN** a user endpoint declares a 2xx generation body larger than 8 MiB
- **THEN** the response is rejected before body consumption and the original body is cancelled

#### Scenario: Existing error and probe limits

- **WHEN** a non-2xx generation response or either protocol's probe response exceeds 64 KiB
- **THEN** the existing overflow outcome and cancellation behavior are unchanged
