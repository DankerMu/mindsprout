## MODIFIED Requirements

### Requirement: Mock Import, Chat and Summary scripts are deterministic

For the same request, the mock provider SHALL produce the same events, with fresh ids each run. Its ops SHALL pass through the same validation and id replacement as real providers. For every task, the mock SHALL emit an `activity` event before each op and each text delta it yields and one `usage` event with a fixed input token count per model turn.

- **Import.** The subject SHALL be the first line of the pasted text. The default script SHALL, in scope `map`, set a title, and in either scope add a tree three levels deep below the target over two model turns. In scope `node`, no Import script, default or reserved, SHALL call `set_title`.
- **Chat.** The subject SHALL be the message. The default script SHALL reply with fixed text and add one child under the first node marked `<<SELECTED>>` in outline order, or under the primary root when nothing is selected. `mock:text-only` SHALL reply with fixed text and call no tool. `mock:edit-all` SHALL emit one `add_children`, one `update_node`, one `delete_node` and one `move_node`, each acting on a first-level node. `mock:wait-after-1` SHALL reply with fixed text, emit one `add_children` of one child under the primary root's first first-level node (under the primary root when it has none), and then emit nothing until the request's signal aborts; its attempt SHALL NOT end normally.
- **Summary.** The script SHALL reply with a fixed summary text. When any condensed turn's user text is `mock:summary-fails`, every attempt SHALL fail with a transport error before any text. When any condensed turn's user text is `mock:summary-fails-late`, every attempt SHALL emit one text delta and then fail with a transport error.

For Import and Chat, these reserved subjects SHALL override the script:

- `mock:invalid-first`: invalid output on every attempt, with no text or op before it.
- `mock:refused`: a refusal.
- `mock:error-after-1`: exactly one op, then a transport error, as for Grow.

#### Scenario: Deterministic import

- **WHEN** the mock imports the same text in scope `map` twice
- **THEN** both runs emit an `update_node` on the primary root and `add_children` ops reaching three levels below it, over two model turns, with identical texts and structure and different ids

#### Scenario: Mock node import sets no title

- **WHEN** the mock imports in scope `node`
- **THEN** no `update_node` is emitted and the attempt ends normally

#### Scenario: Mock import subject is the first line

- **WHEN** the mock imports text whose first line is `mock:refused`, followed by other lines
- **THEN** the request ends with `refused` after exactly one provider request

#### Scenario: Mock import invalid output

- **WHEN** the mock imports text whose first line is `mock:invalid-first`
- **THEN** the request ends with `invalid-output` after exactly two provider requests and no op

#### Scenario: Mock import error after one op

- **WHEN** the mock imports text whose first line is `mock:error-after-1`
- **THEN** exactly one op is emitted before a `provider-error`

#### Scenario: Deterministic chat reply

- **WHEN** the mock answers the same ordinary message twice with nothing selected
- **THEN** both runs emit the same reply text and one `add_children` op of one child under the primary root, with different ids

#### Scenario: Mock chat follows the selection

- **WHEN** the mock answers an ordinary message while nodes A and B are selected and B comes first in the outline
- **THEN** its one child is added under B

#### Scenario: Mock chat invalid output

- **WHEN** the mock answers `mock:invalid-first`
- **THEN** no text precedes the invalid call, and the request ends with `invalid-output` after exactly two provider requests

#### Scenario: Mock chat refusal

- **WHEN** the mock answers `mock:refused`
- **THEN** the request ends with `refused` after exactly one provider request

#### Scenario: Mock text-only chat

- **WHEN** the mock answers `mock:text-only`
- **THEN** it emits reply text and no op, and the attempt ends normally

#### Scenario: Mock edit-all chat

- **WHEN** the mock answers `mock:edit-all` on a map whose primary root has three first-level nodes
- **THEN** it emits exactly one op of each of the four kinds, each acting on a first-level node

#### Scenario: Mock chat waits for the abort after one op

- **WHEN** the mock answers `mock:wait-after-1` on a map whose primary root has a first-level node
- **THEN** it emits the reply text and exactly one `add_children` op under that node, and then emits nothing and does not end until the request's signal aborts, when it rejects with the signal's abort reason

#### Scenario: Mock chat error after one op

- **WHEN** the mock answers `mock:error-after-1`
- **THEN** exactly one op is emitted before a `provider-error`

#### Scenario: Mock summary

- **WHEN** the mock summarises turns none of which is `mock:summary-fails`
- **THEN** it emits the fixed summary text and no op

#### Scenario: Mock summary failure

- **WHEN** the mock summarises turns one of which has user text `mock:summary-fails`
- **THEN** every attempt fails with a transport error, so the shared retry fails too, and the request ends with `provider-error` after exactly two provider requests

#### Scenario: Mock summary failure after text

- **WHEN** the mock summarises turns one of which has user text `mock:summary-fails-late`
- **THEN** every attempt emits one text delta and then fails with a transport error, the request ends with `provider-error` after exactly two provider requests, and no text reaches the request's caller

#### Scenario: Mock usage and activity

- **WHEN** the mock runs any task
- **THEN** an `activity` event precedes each of its ops and text deltas, and each model turn emits one `usage` event with the same fixed count
