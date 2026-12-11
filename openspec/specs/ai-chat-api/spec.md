# ai-chat-api Specification

## Purpose

Publish map chat as one authenticated HTTP endpoint that streams the model's reply text and validated TreeOps to the editor as server-sent events, and stores each turn in the map's chat history when the stream ends.

## Requirements

### Requirement: Chat accepts only JSON from a signed-in session

`POST /api/ai/chat` SHALL answer 415 to any content type other than `application/json`. It SHALL then verify the session itself, before reading the body:

- without a valid session it SHALL answer 401 `unauthenticated`;
- a present Session binding header that differs from the session's exact username, including an empty one, SHALL also answer 401.

No provider SHALL be called and no chat history SHALL be read or written in any of these cases.

#### Scenario: Form-encoded chat body

- **WHEN** a request posts `application/x-www-form-urlencoded` to `/api/ai/chat`
- **THEN** the response is 415 and no provider is called

#### Scenario: Chat signed out

- **WHEN** a request without a session cookie posts a valid chat body
- **THEN** the response is 401 `unauthenticated` and no provider is called

#### Scenario: Chat binding mismatch

- **WHEN** a signed-in user's chat request carries a Session binding for a different username, or an empty one
- **THEN** the response is 401 `unauthenticated` and no provider is called

### Requirement: Chat JSON body is byte-bounded at 1 MiB

After the JSON and session checks, the route SHALL reject a body larger than 1048576 bytes with 413 `{ "error": "too-large" }`, before validation, the map check, provider resolution or provider work. The limit SHALL cover both the declared `content-length` and the bytes actually streamed. A body of exactly 1048576 bytes SHALL continue to validation.

#### Scenario: Chat declared overflow

- **WHEN** a signed-in user posts a chat body with a declared content length of 1048577 bytes
- **THEN** the response is 413 `too-large`, the body is not read, and no provider is resolved or called

#### Scenario: Chat chunked overflow

- **WHEN** a signed-in user streams more than 1048576 bytes to `/api/ai/chat` without a truthful declaration
- **THEN** the response is 413 `too-large`

#### Scenario: Chat validation at the limit

- **WHEN** a signed-in user posts exactly 1048576 bytes that fail the body schema, or malformed UTF-8
- **THEN** the response is 400 `invalid-input`, not 413, and no provider is called

### Requirement: Chat request body is validated before streaming

The body SHALL be a JSON object with exactly `mapId`, `message`, `title`, `roots` and `selectedIds`:

- `mapId` SHALL be a non-empty string.
- `message` SHALL be a string that is not blank after trimming.
- `title` SHALL be a string.
- `roots` SHALL be a non-empty array of outline nodes. Each outline node SHALL be an object with `id` (a non-empty string), `text` (a string) and `children` (an array of outline nodes), and MAY carry `note` (a string) and `color` (one of the colour tokens `red`, `orange`, `yellow`, `green`, `blue` or `purple`). No other field SHALL be accepted.
- Every `id` SHALL be unique across the whole forest.
- `selectedIds` SHALL be an array of strings, each naming a node of the forest. It MAY be empty.

There SHALL be no depth limit: a body that meets these rules SHALL be accepted at any nesting depth within the byte bound. Any other body, including malformed JSON or UTF-8, SHALL answer 400 `invalid-input`, and never 500. No provider SHALL be called and no chat history SHALL be read or written.

#### Scenario: Blank message

- **WHEN** a signed-in user posts a chat body whose `message` is `'   '`
- **THEN** the response is 400 `invalid-input` and no provider is called

#### Scenario: Selected id not in the forest

- **WHEN** `selectedIds` contains an id that names no node in `roots`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Duplicate node id in chat

- **WHEN** two outline nodes of a chat body share an id
- **THEN** the response is 400 `invalid-input`

#### Scenario: Request colour not a token

- **WHEN** an outline node of a chat body carries `color: "pink"`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Collapse state sent

- **WHEN** an outline node carries a `collapsed` or `position` field
- **THEN** the response is 400 `invalid-input`

#### Scenario: Nothing selected

- **WHEN** a signed-in user posts a valid chat body with `selectedIds: []` and the mock provider configured
- **THEN** the response is 200 and streams to a terminal event

### Requirement: Chat requires a map the user owns

After validation and before provider resolution, the route SHALL check that `mapId` names a stored map of the signed-in user. When the map is absent or belongs to another user, it SHALL answer 404 `{ "error": "not-found" }` as JSON, and no provider SHALL be called and no chat history SHALL be read or written. The route SHALL NOT create, modify or delete the stored map; edits reach the map only through the ops the client applies.

#### Scenario: Another user's map

- **WHEN** `bob` posts a valid chat body whose `mapId` is the id of a map only `alice` has
- **THEN** the response is 404 `not-found`, no provider is called, and alice's map and chat history are unchanged

#### Scenario: Invalid body for a map not owned

- **WHEN** `bob` posts a body with a blank `message` and the id of a map only `alice` has
- **THEN** the response is 400 `invalid-input`, not 404

#### Scenario: Map check before provider resolution

- **WHEN** `AI_PROVIDER` is unset, the user has no provider configuration, and the user posts a valid chat body for a map they do not have
- **THEN** the response is 404 `not-found`, not 503

#### Scenario: Stored map untouched

- **WHEN** a chat request on the user's map completes with edits
- **THEN** the stored map record is the same as before the request

### Requirement: Chat resolves its provider like Generate and has no quota

After the map check, the route SHALL resolve the provider exactly as Generate does (`ai-provider`):

- When neither a platform provider nor a user configuration exists, it SHALL answer 503 `ai-unavailable`.
- When the user's configuration cannot be used, it SHALL answer 503 `provider-settings-unavailable`.

No daily quota SHALL apply: the route SHALL never answer 429.

#### Scenario: Chat with AI disabled

- **WHEN** `AI_PROVIDER` is unset, the user has no configuration, and the user posts a valid chat body for their own map
- **THEN** the response is 503 `ai-unavailable` and no chat history is read or written

#### Scenario: Chat with an unusable user configuration

- **WHEN** a signed-in user whose stored key cannot be decrypted posts a valid chat body for their own map
- **THEN** the response is 503 `provider-settings-unavailable` and no provider is called

#### Scenario: Repeated chat is never refused for quota

- **WHEN** a signed-in user posts 20 valid chat bodies in a row with the mock provider configured
- **THEN** every response is 200 and none is 429

### Requirement: The stored history is read before the stream opens

After provider resolution and before it answers 200, the route SHALL read once what the request needs from the map's chat history: the model's view (`chat-history`) and the calibration numbers (`ai-context-budget`). When this read fails, the route SHALL answer 500 `{ "error": "internal" }` as JSON and log one `ai.chat.failed` entry (`api-failure-diagnostics`); no provider SHALL be called and nothing SHALL be stored. The route SHALL NOT read the history again inside the stream: after a summary is stored, the request is rebuilt from the summary text the server holds (`ai-context-budget`).

#### Scenario: History read fails

- **WHEN** a signed-in user posts a valid chat body for their own map and the history read fails in the database
- **THEN** the response is 500 `internal` as JSON, not an event stream, one `ai.chat.failed` entry is logged, and no provider is called

#### Scenario: History read follows provider resolution

- **WHEN** `AI_PROVIDER` is unset, the user has no configuration, and the history read would fail
- **THEN** the response is 503 `ai-unavailable`, not 500

#### Scenario: One history read per request

- **WHEN** a chat request stores a summary and then sends its chat request to the provider
- **THEN** the map's history was read exactly once for that request

### Requirement: Chat streams reply text, ops and exactly one terminal event

A request that passes every check SHALL answer 200 with content type `text/event-stream` and `cache-control: no-store`. The stream SHALL carry zero or more of these events, in the order the model produced them:

- `op`, whose data is one TreeOp;
- `text`, whose data is `{ "delta": <string> }`, a piece of the reply text.

It SHALL end with exactly one terminal event:

- `done` with data `{ "changes": { "added", "updated", "deleted", "moved" } }`, the counts of the stream's ops under `ai-provider` "Chat changes are counted once"; or
- `error` with data `{"code","message","source"}`, where `code` is one of `timeout`, `provider-error`, `invalid-output`, `refused`, `context-too-large` or `summary-failed`, `message` is a fixed diagnostic text for that code, and `source` is `platform` or `user`, the source of the resolved provider.

No other event type SHALL be sent; provider usage and activity SHALL stay on the server. The reply is the concatenation of the `text` deltas in order. The single retry before anything was emitted follows `ai-provider`, so a retried attempt SHALL NOT repeat text already sent.

#### Scenario: Mock chat with an edit

- **WHEN** a signed-in user posts the message `你好` with one selected node and the mock provider
- **THEN** the stream carries at least one `text` event and one `add_children` op whose parent is the selected node, then `done` whose `changes` are `{ "added": 1, "updated": 0, "deleted": 0, "moved": 0 }`

#### Scenario: Mock chat without a selection

- **WHEN** a signed-in user posts the message `你好` with `selectedIds: []` and the mock provider
- **THEN** the one `add_children` op's parent is the primary root

#### Scenario: Text-only reply

- **WHEN** a signed-in user posts the message `mock:text-only` with the mock provider
- **THEN** the stream carries at least one `text` event, no `op` event, and `done` whose `changes` are all 0

#### Scenario: One edit of each kind

- **WHEN** a signed-in user posts the message `mock:edit-all` on a map whose primary root has three first-level nodes
- **THEN** the stream carries one `add_children`, one `update_node`, one `delete_node` and one `move_node` op, and `done` reports `updated`, `deleted` and `moved` as 1 and `added` as the number of nodes the `add_children` op created

#### Scenario: Error after partial output

- **WHEN** a signed-in user posts the message `mock:error-after-1`
- **THEN** the stream carries exactly one `op` event, then one `error` event with code `provider-error` and source `platform`, and no `done`

#### Scenario: Invalid output on every attempt

- **WHEN** a signed-in user posts the message `mock:invalid-first`
- **THEN** the stream carries no `text` or `op` event and ends with one `error` event with code `invalid-output`

### Requirement: Chat ops stay within the chat vocabulary

Every `op` event of a chat stream SHALL be one of `add_children`, `update_node`, `delete_node` or `move_node`, validated by the Chat task (`ai-provider`). As seen by the client, this SHALL mean:

- every node an op refers to exists in the request's forest or was created earlier in the same stream, and was not deleted earlier in the same stream;
- every created node has a fresh id issued by the server;
- no `delete_node` or `move_node` names the primary root;
- every `move_node` has a non-null parent;
- no op changes a node's collapse state or a floating root's position, and no op creates a floating root.

Model output that would break these rules SHALL never be repaired. It SHALL fail the attempt as invalid output; the attempt is retried only under the `ai-provider` retry rule, and otherwise the stream ends with `error` `invalid-output`. Ops and text already sent SHALL stay sent.

#### Scenario: Invalid call after an op

- **WHEN** the model's attempt, after one op was sent, calls the delete tool on the primary root's alias
- **THEN** no `delete_node` naming the primary root is sent, the stream ends with `error` `invalid-output`, and the earlier op is not withdrawn

#### Scenario: Ops never touch layout state

- **WHEN** any chat stream completes
- **THEN** none of its ops carries a collapsed flag or a position, and every `move_node` has a non-null parent

### Requirement: Chat refusals for context are error events

The check that the request fits the provider's context length, and the compaction of the stored history, run inside the stream as defined in `ai-context-budget`. Their refusals SHALL be API-visible only as follows:

- When the summary of the stored history fails, or succeeds and cannot be stored, the stream SHALL carry no `op` or `text` event and end with `error` `summary-failed`.
- When the request does not fit after every compaction step, the stream SHALL carry no `op` or `text` event and end with `error` `context-too-large`.

In both cases the chat provider call SHALL NOT be made and no turn SHALL be stored. A summary that cannot be stored SHALL also be logged as one `warn` entry without content (`ai-context-budget` "A summary request is retried once and fails closed"); it SHALL NOT answer 500, because the 200 stream is already open. A successful compaction SHALL NOT change the event stream; it is visible only as a summary entry in the chat history (`chat-history`).

#### Scenario: Summary fails twice

- **WHEN** a request does not fit with its stored turns and the summary fails on both of its provider calls
- **THEN** exactly two provider calls were made for the summary, the response is 200, the stream carries exactly one event, `error` `summary-failed`, and the chat history is unchanged

#### Scenario: Summary cannot be stored

- **WHEN** a request needs a summary, the summary call succeeds, and storing the summary fails in the database
- **THEN** the response is 200, the stream carries exactly one event, `error` `summary-failed`, no chat provider call is made, the chat history is unchanged, and one `warn` log entry is written without the summary text

#### Scenario: Map too large for the context

- **WHEN** a request does not fit even with hidden notes and without its prior messages
- **THEN** the stream carries exactly one event, `error` `context-too-large`, no provider call is made for a summary or for the chat, and neither a turn nor a summary is stored

### Requirement: The client can stop a chat

When the client disconnects before the terminal event, the server SHALL abort the provider call and stop producing events. It SHALL still apply the storing rule of "A chat turn is stored when its stream ends" to what was sent before the disconnect.

#### Scenario: Browser stops the chat

- **WHEN** the client aborts its request after the first `text` event
- **THEN** the provider call observes the abort and no further provider work is done

### Requirement: A chat turn is stored when its stream ends

When the stream ends, the server SHALL store at most one turn in the map's chat history (`chat-history`), holding the message, the reply text sent, the `changes` counts of the ops sent and a status:

- `completed` when the stream ended with `done`;
- `stopped` when the client disconnected before the terminal event, and `failed` when the stream ended with `error`, but in both cases only if at least one `text` or `op` event had been sent;
- nothing in every other case, including every refusal before the stream, a failed history read ("The stored history is read before the stream opens") and both refusals of "Chat refusals for context are error events".

For a stream that ends with `done` or `error`, the turn SHALL be stored before that terminal event is sent. If storing fails, the route SHALL log one `warn` entry that carries none of the message, reply, map title, node texts or notes, and SHALL still send the terminal event; the turn is then missing from the history and the map is unaffected.

`changes` counts the ops the server sent. When the client rolls a turn back after a reducer rejection (`chat-panel` "A rejected chat op rolls the turn back"), it aborts the request, so the turn SHALL be stored as `stopped`, with counts that include the ops the client rolled back.

#### Scenario: Text-only turn stored as completed

- **WHEN** a `mock:text-only` chat ends with `done`
- **THEN** the map's history ends with one turn with status `completed`, the reply text that was streamed, and all change counts 0

#### Scenario: Stop after some text

- **WHEN** the client aborts after receiving one `text` event and no op
- **THEN** the map's history ends with one turn with status `stopped` whose reply is the text sent before the abort

#### Scenario: Stop before anything was sent

- **WHEN** the client aborts before any `text` or `op` event
- **THEN** no turn is stored

#### Scenario: Failure with nothing sent

- **WHEN** a chat stream ends with `error` `refused` before any `text` or `op` event
- **THEN** no turn is stored

#### Scenario: Failure after an edit

- **WHEN** a chat stream sends one `add_children` op creating one node and then ends with `error` `provider-error`
- **THEN** the map's history ends with one turn with status `failed` and `added` 1

#### Scenario: Stored before done

- **WHEN** the client reads the history of the map as soon as it receives `done`
- **THEN** the history already contains the turn

#### Scenario: Storing fails

- **WHEN** a chat stream has sent text and storing its turn fails
- **THEN** the stream still ends with its terminal event, one `warn` log entry is written without the message or reply text, and the map's history does not contain the turn

#### Scenario: Client rollback stored as stopped

- **WHEN** the client receives one `add_children` op creating one node, rejects it in its reducer and aborts the request
- **THEN** the map's history ends with one turn with status `stopped` and `added` 1

### Requirement: Chat logs carry no conversation or map text

The chat request SHALL be logged by the provider's request log with mode `chat` (`ai-provider`). An unexpected failure before the stream opens, including a failed map check or history read, SHALL answer 500 `internal` and log one `ai.chat.failed` entry (`api-failure-diagnostics`). Once the 200 stream is open, the route SHALL NOT answer 500: a database failure there has only the outcomes of "Chat refusals for context are error events" (the summary) and "A chat turn is stored when its stream ends" (the turn), each logged as one `warn` entry. No log entry SHALL contain the message, the reply text, the stored history, the summary text, the map title, node texts or notes.

#### Scenario: Chat route logs without content

- **WHEN** a chat request on a map titled `私密计划` with a note `私密备注` sends the message `私密问题` and completes, and a second chat request on the same map fails because its history cannot be read
- **THEN** the first request's log entry carries `mode: "chat"`, the second answers 500 `internal` with one `ai.chat.failed` entry, and no log entry contains `私密计划`, `私密备注`, `私密问题` or any reply text

### Requirement: Chat published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/chat` with all of the following:

- its request body;
- the JSON error responses 400, 401, 404 `not-found`, 413 and 415, and no 429;
- 503 with the codes `ai-unavailable` and `provider-settings-unavailable`;
- the event-stream response with the `op`, `text`, `done` and `error` events, the `changes` payload of `done`, and `context-too-large` and `summary-failed` among the `error` codes.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases. The key-route inventory in `constraints.yaml` SHALL list the route as covered by smoke.

#### Scenario: Chat contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/chat` with every listed response and event, and matches the document

#### Scenario: Chat smoke against the verification server

- **WHEN** `pnpm smoke` runs against the server started with `pnpm dev:bg`
- **THEN** the chat 401 and 400 cases pass, and a valid request on the smoke user's own map streams from the mock provider to `done` with no real provider call
