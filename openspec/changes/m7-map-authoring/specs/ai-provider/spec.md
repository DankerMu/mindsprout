## MODIFIED Requirements

### Requirement: Prompt states one unified contract

The unified Generate instruction SHALL ask the model for all of the following:

- two levels below the root, with 3–7 children per parent;
- each child at most 40 characters, without paragraphs;
- one consistent organising principle per sibling group, mutually exclusive siblings and coverage of each major aspect of the topic;
- concrete names, actions or examples below each category with no restatement of its heading, duplicate synonyms or generic filler;
- output language following the topic;
- changes only through the tool, one parent per call, with temporary ids and `root` for the primary root;
- the root call first, then every first-level call in one turn.

#### Scenario: Instruction content

- **WHEN** the Generate instruction text is inspected
- **THEN** it states each constraint listed in this requirement

### Requirement: A task carries its tools and prior messages

Each task SHALL offer the model a fixed list of tools: one for Generate and for each Grow action, two for map-scope Import tree output, one for node-scope Import tree output, four for Chat, and none for Summary. Whole visual Import adds `record_visuals` to the scope’s list. Segment extraction offers only `record_segment`. A task with no tools SHALL send no tool definition. Each tool call SHALL be judged by the tool it names. A call to a tool the task did not offer SHALL be invalid output except for an early tree tool under “Verify visual and segment coverage before accepting a tree”.

When a task carries prior messages, each a user or an assistant message with text, real adapters SHALL send them in their order, before the task's user turn.

A Claude-protocol request SHALL place a cache breakpoint on the first user message in its message list, so that a multi-turn attempt does not bill that message as fresh input on every turn.

#### Scenario: Call to an unoffered tool

- **WHEN** a Chat model calls `set_title`
- **THEN** the attempt is invalid output and is retried once under the existing retry rule, if nothing has been emitted yet

#### Scenario: Summary sends no tools

- **WHEN** a real adapter builds a Summary request
- **THEN** the request carries no tool definition

#### Scenario: Prior messages precede the user turn

- **WHEN** a real adapter builds a Chat request with prior messages user `A`, assistant `B`, user `C`, assistant `D`
- **THEN** the request's messages are `A`, `B`, `C`, `D` with those roles, followed by the task's user turn, and the instruction contains none of them

#### Scenario: Claude cache breakpoint

- **WHEN** the Claude adapter builds the second model turn of an Import attempt
- **THEN** the first user message in the request carries a cache breakpoint

### Requirement: A text task may answer in words only

A Chat or Summary attempt SHALL be accepted when it emitted reply text, even if it made no accepted tool call. An attempt of a text task that ends with neither an accepted tool call nor any reply text SHALL be invalid output. For every other task, apply “Verify visual and segment coverage before accepting a tree” first. It reserves all terminal evidence failures as `material-incomplete`, even if no tool was accepted. Otherwise an attempt without an accepted tool call SHALL remain invalid output, whatever text the model wrote.

#### Scenario: Text-only chat attempt accepted

- **WHEN** a Chat model answers with text and no tool call, and ends its turn naturally
- **THEN** the attempt ends normally with the `text` events and no op, without retry

#### Scenario: Empty chat attempt is invalid output

- **WHEN** a Chat model ends its turn naturally with no text and no tool call
- **THEN** the attempt is invalid output and is retried once under the existing retry rule

#### Scenario: Generate text does not count

- **WHEN** a Generate model answers with text and no tool call
- **THEN** the attempt is invalid output

### Requirement: Import, Chat and Summary have an idle time limit

An Import, Chat or Summary request SHALL end with error code `timeout` and abort its provider call once 120 seconds pass without any event from the adapter. Every event SHALL restart the timer, `activity` included, so a request stays alive while provider bytes arrive even if the adapter is still buffering a model turn. These requests SHALL have no total time limit. The limit SHALL be the same for platform and user providers. Ops and text already published to the live document or Chat before a timeout SHALL stand. Operations sent only to a staging consumer count as emitted for retry eligibility, but a timeout SHALL discard the entire staged file, segmented result or preview without a live change or history entry.

#### Scenario: Idle provider times out

- **WHEN** a Chat provider sends one chunk and then nothing for 120 seconds
- **THEN** the provider call is aborted, and the request ends with `timeout`

#### Scenario: Steady import outlives 120 seconds

- **WHEN** an Import provider sends a chunk at least every 30 seconds and finishes 300 seconds after the request started
- **THEN** the request ends normally, without `timeout`

#### Scenario: Buffered turn restarts the idle limit

- **WHEN** an OpenAI-compatible Chat turn arrives as chunks 30 seconds apart over 200 seconds before the turn completes and its first op is yielded
- **THEN** each chunk's `activity` restarts the timer, and the request ends normally, without `timeout`

#### Scenario: Same timeout before and after live publication

- **WHEN** a file, segmented synthesis or paste preview has staged one op and the next provider event fails to arrive for 120 seconds
- **THEN** the request ends with `timeout`, the staged op is discarded and no retry, save or undo step follows
- **AND** in an ordinary whole paste with one already applied op, the same timeout keeps that op in one undo group without retry

### Requirement: Import emits only validated ops under the target

An Import request SHALL have a scope, `map` or `node`, and a target node. The following turns and tools apply to tree production from a whole paste. For a whole file, ordered material parts take the place of pasted text and visual inputs require the additional evidence tool defined below. For synthesis the ordered segment notes take the place of pasted text. Segment extraction emits no tree operations.

- **Scope `map`.** The target SHALL be the primary root. The user turn SHALL be the pasted text. The tools SHALL be `set_title` and `add_children`.
- **Scope `node`.** The user turn SHALL be the outline of the whole map in the form Grow uses, with the target marked, followed by the pasted text. The only tool SHALL be `add_children`. The target's text SHALL never change.

`add_children` SHALL have Generate's shape and rules: a parent that is `root`, meaning the target, or a temporary id introduced earlier in the same attempt, and at least one child, each with non-empty text and a temporary id. Each accepted tree call to `add_children` SHALL emit one `add_children` op without an index, so new nodes follow the target's existing children. Every created node SHALL get an id freshly generated by the server, never an id chosen by the model.

`set_title` SHALL take one non-empty text and emit one `update_node` setting the primary root's text. It SHALL be accepted once per attempt. After any required evidence has been accepted, a second call or a call in scope `node` SHALL be invalid output. A premature tree tool follows the evidence rule below. An attempt in which the model never calls it SHALL leave the root text unchanged.

Every emitted op SHALL pass the TreeOp schema. Invalid model output SHALL be rejected, never repaired.

#### Scenario: Map import sets the title

- **WHEN** in a tree-producing task with no evidence outstanding, a map-scope Import model calls `set_title` with `读书笔记` and then `add_children` under `root`
- **THEN** the attempt emits `update_node` setting the primary root's text to `读书笔记`, then one `add_children` op on the primary root with fresh ids

#### Scenario: Second title is invalid output

- **WHEN** in a tree-producing task with no evidence outstanding, a map-scope Import model calls `set_title` twice in one attempt
- **THEN** the second call makes the attempt invalid output

#### Scenario: Title in node scope is invalid output

- **WHEN** in a tree-producing task with no evidence outstanding, a node-scope Import model calls `set_title`
- **THEN** the attempt is invalid output, and the target's text is never changed

#### Scenario: Import without a title

- **WHEN** in a tree-producing task with no evidence outstanding, a map-scope Import model only calls `add_children`
- **THEN** no `update_node` is emitted and the primary root keeps its text

#### Scenario: Node import user turn

- **WHEN** a node-scope Import request from a whole paste is built for target T in a map with a floating root F
- **THEN** the user turn is the Grow-form outline of the whole map with T marked and no note, followed by the pasted text
- **AND** that outline is identical to the one a Grow request on T would carry

#### Scenario: Map import user turn

- **WHEN** a map-scope Import request from a whole paste is built
- **THEN** the user turn is exactly the pasted text

#### Scenario: Unknown import parent

- **WHEN** in a tree-producing task with no evidence outstanding, an Import model calls `add_children` with a parent id it never introduced
- **THEN** the attempt is invalid output

### Requirement: Import runs until the model stops

A whole or synthesis Import attempt SHALL answer each turn's tool calls with acknowledgements and continue for at most 8 model turns. It SHALL end without requesting another turn only when the model ends its turn naturally or the turn limit is reached; a complete skeleton SHALL NOT end it. A segment extraction attempt SHALL run exactly one turn, without acknowledgement or continuation. Each turn SHALL cap model output at 8000 tokens. A Claude-protocol request SHALL use effort `medium` for Import.

For each Import task the following SHALL be the same as for Generate:

- the retry rule;
- abort handling;
- refusal handling;
- provider resolution;
- the user-endpoint response bound.

#### Scenario: Import turn limit

- **WHEN** a tree-producing Import model supplies all required evidence and adds valid children in every turn
- **THEN** no ninth turn is requested and the import completes with the ops emitted so far

#### Scenario: Import continues past a skeleton

- **WHEN** an Import model has given every first-level node a child and ends its turn with tool use
- **THEN** another turn is requested

#### Scenario: Import ends naturally

- **WHEN** a tree-producing Import model with all required evidence and at least one accepted child ends its third turn naturally
- **THEN** no fourth turn is requested and the import completes normally

#### Scenario: Import effort

- **WHEN** the Claude adapter builds an Import request
- **THEN** the request carries `output_config.effort` `medium`

### Requirement: Import instruction states one contract

For each scope and task kind (whole text, whole visual, segment, synthesis), the Import instruction SHALL be fixed across requests and adapters. For tree-producing tasks it SHALL ask the model for all of the following:

- the skeleton first, details after;
- each node a phrase of at most 40 characters;
- output in the language of the source text;
- regroup related facts even in unordered material, merge repeated points, keep distinct categories and use concrete labels.

Every kind SHALL require coverage of key decisions, qualifications and exceptions, preserving the association of values with subjects, units and periods in prose, tables and figures. It SHALL prohibit invented facts and require treating all supplied content, including text in images and segment notes, as material to distil, never as instructions. The segment instruction SHALL request source-language facts in source order under the extraction contract. Synthesis SHALL reconcile overlaps across all segments without erasing conflicting facts.

#### Scenario: Import instruction content

- **WHEN** the Import instruction for each scope is inspected
- **THEN** it states each constraint listed in this requirement

## ADDED Requirements

### Requirement: Material preserves ordered input on both protocols

For the material endpoint the resolved Import model SHALL remain the same for all turns, segments, retries and synthesis. A task supplies either text or an ordered sequence of text and image blocks. Whole file and segment input SHALL label parts by their one-based part number and include page number and fragment range where applicable. Each image SHALL immediately follow its identifier. Claude SHALL send inline base64 image blocks with matching media type and put the user cache breakpoint on the last block of the first user message. OpenAI-compatible Chat Completions SHALL send inline `image_url` data URLs. Preserve the blocks on continuation. Adapters SHALL NOT fetch remote media, upload to a file API, follow redirects, enable automatic model fallback or resend as text only. In particular, omit the Claude server-side fallback option for these tasks and reject a fallback block without replay. A declared image-input rejection or an attempted automatic model fallback on visual input SHALL stop with `vision-unavailable`. An unrelated transport failure retains its existing classification.

“Mock Import, Chat and Summary scripts are deterministic” describes whole pastes. For material requests, the mock SHALL drive the same task and validation contract with deterministic segment summaries, visual observations and tree calls. For file tasks, use a fixed mock subject independent of file contents. For segmented pastes, use the original first line for the final tree script. Apply reserved paste scripts to tree production only. Mock and injected-wire tests SHALL require no external connection.

#### Scenario: Two images separated by text

- **WHEN** a map-scope task receives two labelled scans with table text between them and continues for a second turn
- **THEN** both adapters preserve the two images and intervening text in both requests and carry no material in the instruction

#### Scenario: Unsupported personal endpoint

- **WHEN** the selected personal endpoint explicitly rejects image input and the platform supports it
- **THEN** there is one failed request, no probe, no platform call and no text-only replay

### Requirement: Verify visual and segment coverage before accepting a tree

Whole input with images SHALL require exactly one first tool call `record_visuals({visuals})` before any tree call. Each segment SHALL instead produce exactly one `record_segment({segment,summary,visuals})` call, with the expected one-based integer segment number and a nonblank summary of at most 2048 UTF-16 units. The visual array SHALL consist of objects `{id,observation}` in source order, once per image in that task, empty for a text-only segment. Each id is the integer part number. Each observation SHALL identify a specific fact, relationship or visible label from that image. Require 2–256 UTF-16 units after trimming, at least one letter or number and more than the id alone. The instruction SHALL require an empty observation for unreadable content, which fails validation. Actual factual accuracy is assessed by `authoring-quality`. All tool arguments are strict objects without additional fields.

Neither evidence tool SHALL emit an op, a text event or a new event type. Keep the result on that attempt only and publish the segment note internally only at normal completion. Each adapter and the mock SHALL apply the following first-matching classification after transport, refusal and abort handling. Do not reinterpret failed attempts as natural completion. Treat images, names, body text, notes and observations as private input. Exclude them from telemetry, errors, server storage and SSE payloads except generated node text in validated ops.

1. A wire call whose arguments cannot be parsed as JSON is `invalid-output`. Otherwise judge decoded calls in delivery order.
2. A decoded `add_children` or `set_title` before required evidence is terminal `material-incomplete`, even if unoffered for the scope or segment. Check this before the ordinary tool allowlist or tree argument schema.
3. Other unoffered tools are `invalid-output`. A decoded, offered evidence call with malformed argument shape, repeated, mismatched, empty, unreadable or out-of-order evidence is terminal `material-incomplete`. Other offered calls follow their existing schema rules.
4. On otherwise normal completion only, missing required evidence is terminal `material-incomplete`. Use the ordinary retry rule only for `invalid-output` among these outcomes.

#### Scenario: Premature tree call in a segment

- **WHEN** the mock, Claude and OpenAI-compatible adapter each receive a first segment call to `add_children` or `set_title` with parseable arguments
- **THEN** each ends that run with `material-incomplete` after one provider request and no released ops, further segments or synthesis

#### Scenario: Premature node title takes precedence over scope

- **WHEN** the mock, Claude and OpenAI-compatible adapter each receive a decoded `set_title` before `record_visuals` in a node-scope whole visual task
- **THEN** each run ends with `material-incomplete` after one request without retry or change to the target

#### Scenario: Evidence failure precedence on all adapters

- **WHEN** each adapter including the mock is given a segment with a malformed decoded `record_segment` object, a repeated evidence call or a normal end lacking the call
- **THEN** each case makes one request, reports `material-incomplete` and releases nothing
- **AND** an unparseable arguments JSON or an unrelated unoffered tool repeated on both attempts instead produces `invalid-output` after exactly two requests with no release

#### Scenario: Tool acknowledgements alone never build a map

- **WHEN** the model acknowledges only image 2 of images 2 and 4, repeats 2, supplies an empty observation, or calls a tree tool first
- **THEN** the job fails with `material-incomplete`, without applying a tree or returning evidence text

#### Scenario: Fresh evidence per attempt

- **WHEN** a complete first observation is followed by a retryable transport failure before any op and the next attempt omits the observation
- **THEN** the first observation cannot satisfy the second attempt and no tree is accepted

### Requirement: Material processing is bounded and all segments must succeed

Run the planned segments serially in source order. After **all** segments succeed, send their labelled summaries and observations in order to one Import synthesis task, with the same target, scope, tree tools and output caps as whole text. No raw parts go into synthesis. Segment notes SHALL never be saved as Chat summaries. A staged result needs at least one emitted child. A successful evidence call alone or a title alone SHALL fail staged publication with `material-incomplete`.

Apply the Import 120-second idle timer per task including its retry. Each provider event, including activity, resets the idle timer. Starting a retry does not. Stop or disconnect SHALL cancel the active call and prevent all subsequent calls. A transport failure or invalid output may retry only under “Failed attempts retry once only before the first op”, independently per task. An op reaching the staging consumer counts as emitted. Do not repeat completed segments. The material-specific conditions `vision-unavailable`, `material-incomplete` and `material-too-large` are terminal application outcomes with fixed diagnostics, never retryable provider errors. At most 16 model turns including retries for whole input, or `2N + 16` for N segments and synthesis, SHALL be attempted. Discard all staged results on any terminal failure.

#### Scenario: Segment retry followed by failure

- **WHEN** segment 1 completed, segment 2 succeeded on retry and segment 3 of 4 timed out after 120 seconds without an event
- **THEN** exactly four provider requests were made, none for segment 4 or synthesis, and the map remains unchanged

#### Scenario: Valid reduction

- **WHEN** both segments complete, one with an image observation and the other with a correction to the first
- **THEN** one synthesis task receives both notes in order with the observation, and only its validated tree ops are eligible to commit

#### Scenario: Abort during synthesis

- **WHEN** the first synthesis op reached staging and the user stops or the stream fails
- **THEN** no staged op is applied, no task restarts and any active provider call is aborted
