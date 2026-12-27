# ai-import-api Specification

## Purpose

Publish text import as one authenticated, stateless HTTP endpoint that distils a pasted text into validated TreeOps under a target node and streams them to the editor as server-sent events, without storing the text.

## Requirements

### Requirement: Import accepts only JSON from a signed-in session

`POST /api/ai/import` SHALL answer 415 to any content type other than `application/json`. It SHALL then verify the session itself, before reading the body:

- without a valid session it SHALL answer 401 `unauthenticated`;
- a present Session binding header that differs from the session's exact username, including an empty one, SHALL also answer 401.

No provider SHALL be called in any of these cases.

#### Scenario: Form-encoded import body

- **WHEN** a request posts `application/x-www-form-urlencoded` to the import route
- **THEN** the response is 415 and no provider is called

#### Scenario: Signed out

- **WHEN** a request without a session cookie posts a valid import body
- **THEN** the response is 401 `unauthenticated` and no provider is called

#### Scenario: Binding mismatch

- **WHEN** a signed-in user's import request carries a Session binding for a different username
- **THEN** the response is 401 `unauthenticated` and no provider is called

#### Scenario: Empty binding

- **WHEN** a signed-in user's import request carries an empty Session binding header
- **THEN** the response is 401 `unauthenticated` and no provider is called

### Requirement: Import JSON body is byte-bounded at 1 MiB

After the JSON and session checks, the route SHALL reject a body larger than 1048576 bytes with 413 `{ "error": "too-large" }`, before validation, provider resolution or provider work. The limit SHALL cover both the declared `content-length` and the bytes actually streamed. A body of exactly 1048576 bytes SHALL continue to validation. Beyond this bound and the context fit check, the route SHALL apply no limit to the length of `text`.

#### Scenario: Declared overflow

- **WHEN** a signed-in user posts JSON with a declared content length of 1048577 bytes
- **THEN** the response is 413 `too-large`, the body is not read, and no provider is resolved or called

#### Scenario: Chunked overflow

- **WHEN** a signed-in user streams more than 1048576 bytes without a truthful declaration
- **THEN** the response is 413 `too-large`

#### Scenario: Validation at the limit

- **WHEN** a signed-in user posts exactly 1048576 bytes that fail the body schema, or malformed UTF-8
- **THEN** the response is 400 `invalid-input`, not 413, and no provider is called

#### Scenario: Long text accepted

- **WHEN** a signed-in user posts a valid body under 1 MiB whose `text` is 300000 ASCII characters, with the mock provider configured
- **THEN** the response is 200 `text/event-stream`, not 400

### Requirement: Import request body is validated before streaming

The body SHALL be a JSON object with exactly `text`, `scope`, `targetId`, `title` and `roots`:

- `text` SHALL be a string that is not blank after trimming.
- `scope` SHALL be `map` or `node`.
- `title` SHALL be a string.
- `roots` SHALL be a non-empty array of outline nodes. Each outline node SHALL be an object with exactly `id` (a non-empty string), `text` (a string) and `children` (an array of outline nodes).
- Every `id` SHALL be unique across the whole forest.
- `targetId` SHALL name a node of the forest.
- When `scope` is `map`, the target SHALL be the first root, it SHALL have no children, and `roots` SHALL contain no other root.

There SHALL be no depth limit on `roots` within the byte bound. Any other body, including malformed JSON or UTF-8, SHALL answer 400 `invalid-input` at any nesting depth, and never 500. No provider SHALL be called.

#### Scenario: Blank import text

- **WHEN** a signed-in user posts a body whose `text` is `"   "`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Unknown scope

- **WHEN** `scope` is `floating`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Map scope on a non-empty map

- **WHEN** `scope` is `map` and the target root has a child
- **THEN** the response is 400 `invalid-input`

#### Scenario: Map scope with a floating root

- **WHEN** `scope` is `map` and `roots` holds a second root
- **THEN** the response is 400 `invalid-input`

#### Scenario: Map scope on a non-root target

- **WHEN** `scope` is `map` and `targetId` names a node that is not the first root
- **THEN** the response is 400 `invalid-input`

#### Scenario: Node scope on a populated target

- **WHEN** `scope` is `node`, `targetId` names a node with three children inside a floating tree, and the mock provider is configured
- **THEN** the response is 200 `text/event-stream`

#### Scenario: Unknown import target

- **WHEN** `targetId` names no node in `roots`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Duplicate import id

- **WHEN** two outline nodes share an id
- **THEN** the response is 400 `invalid-input`

#### Scenario: Note field in the import outline

- **WHEN** an outline node carries a `note` field
- **THEN** the response is 400 `invalid-input`

#### Scenario: Deep invalid import nesting

- **WHEN** a body under 1 MiB nests outline nodes 20000 levels deep with a duplicate id at the deepest level
- **THEN** the response is 400 `invalid-input`, not 500

### Requirement: Import resolves its provider like Generate and has no quota

After validation, the route SHALL resolve the provider exactly as Generate does (`ai-provider` "The provider is resolved per user without fallback"):

- When neither a platform provider nor a user configuration exists, it SHALL answer 503 `ai-unavailable`.
- When the user's configuration cannot be used, it SHALL answer 503 `provider-settings-unavailable`.
- Body validation SHALL take precedence over both answers.

The route SHALL apply no usage quota and SHALL never answer 429.

#### Scenario: AI disabled for import

- **WHEN** `AI_PROVIDER` is unset, the user has no configuration, and the user posts a valid import body
- **THEN** the response is 503 `ai-unavailable`

#### Scenario: Unusable user configuration

- **WHEN** a signed-in user whose stored key cannot be decrypted posts a valid import body
- **THEN** the response is 503 `provider-settings-unavailable` and no provider is called

#### Scenario: Validation before resolution

- **WHEN** `AI_PROVIDER` is unset, the user has no configuration, and the user posts a blank `text`
- **THEN** the response is 400 `invalid-input`, not 503

#### Scenario: Repeated imports are never throttled

- **WHEN** one signed-in user posts three valid import bodies in a row with the mock provider configured
- **THEN** every response is 200 `text/event-stream` and none is 429

### Requirement: An import that does not fit the context is refused before the provider call

After provider resolution, the route SHALL check that the request fits the resolved provider's context length under the rule defined in `ai-context-budget`. A request that does not fit SHALL answer 200 `text/event-stream` with no `op` event and exactly one terminal `error` event with code `context-too-large`, whose `source` is the source of the resolved provider. No provider call SHALL be made.

#### Scenario: Text larger than the context

- **WHEN** the mock provider is configured with `AI_CONTEXT_TOKENS` set to 1000 and a signed-in user posts a valid body whose `text` is 10000 CJK characters
- **THEN** the stream carries one `error` event with code `context-too-large` and source `platform`, no `op` event, and no provider is called

#### Scenario: Refusal follows admission

- **WHEN** the same oversized text is posted with a `targetId` that names no node
- **THEN** the response is 400 `invalid-input`, not an event stream

### Requirement: Import streams op events and exactly one terminal event

A valid, admitted request that fits SHALL answer 200 with content type `text/event-stream` and `cache-control: no-store`. The stream SHALL carry zero or more `op` events, each carrying one TreeOp, and no other non-terminal event. It SHALL end with exactly one terminal event:

- `done` with data `{ "truncated": <boolean> }`; or
- `error` with data `{"code","message","source"}`, where `code` is one of `timeout`, `provider-error`, `invalid-output`, `refused` or `context-too-large`, `message` is a fixed diagnostic text for that code, and `source` is `platform` or `user`.

`truncated` SHALL follow the rule of Generate's `done` (`ai-generate-api` "Success streams op events and exactly one terminal event"): always present, the only field, and `true` exactly when the attempt that completed the request reported truncation (`ai-provider` "An attempt reports whether a cap dropped a node"). The caps are those of "Import output is truncated at its caps".

When the client disconnects before the terminal event, the server SHALL abort the provider call and stop producing events.

#### Scenario: Mock map import streams to done

- **WHEN** a signed-in user posts a valid map-scope body with the mock provider configured
- **THEN** the stream carries one `update_node` op on `targetId` that sets its text and at least one `add_children` op, then `done` with data `{"truncated":false}`

#### Scenario: Mock node import streams to done

- **WHEN** a signed-in user posts a valid node-scope body with the mock provider configured
- **THEN** the stream carries at least one `add_children` op and no `update_node` op, then `done` with data `{"truncated":false}`

#### Scenario: Import over a cap

- **WHEN** the resolved provider's model gives the target 12 new children across its calls and ends normally
- **THEN** the stream carries only the first 10 new children, then `done` with data `{"truncated":true}`

#### Scenario: Import error after partial output

- **WHEN** the pasted text's first line is `mock:error-after-1`
- **THEN** the stream carries 1 `op` event, then one `error` event with code `provider-error` and source `platform`, and no `done`

#### Scenario: Import refusal frame

- **WHEN** the pasted text's first line is `mock:refused`
- **THEN** the stream carries no `op` event and one `error` event with code `refused`

#### Scenario: Browser stops the import

- **WHEN** the client aborts after the first op event
- **THEN** the provider call observes the abort and no further provider work is done

### Requirement: Import ops only add nodes under the target

Every `add_children` op SHALL add new nodes under `targetId` or under a node created earlier in the same stream, and every new node SHALL have a fresh id that is not in the request's forest. In scope `node`, no op SHALL change, move or delete any node of the request's forest. In scope `map`, the only op that changes a node of the request's forest SHALL be at most one `update_node` on `targetId` that sets its text; a model that never names the map SHALL produce no such op. A title in scope `node`, or a second title in scope `map`, SHALL be treated as invalid output under the retry rule of `ai-provider`; it SHALL never be streamed as an op. A second title after the first has been streamed SHALL end the stream with `error` code `invalid-output`.

#### Scenario: Existing nodes untouched in node scope

- **WHEN** a node-scope import completes for a target with two children
- **THEN** no streamed op references either existing child or changes the target, and every created id is absent from the request's forest

#### Scenario: Import without a title

- **WHEN** a map-scope import's model adds children but never names the map
- **THEN** the stream carries no `update_node` op and ends with `done`

#### Scenario: Second title rejected

- **WHEN** a map-scope import's model names the map, the title op is streamed, and the model then names the map again
- **THEN** the stream carries exactly one `update_node` op and ends with an `error` event with code `invalid-output`

### Requirement: Import output is truncated at its caps

Counted from the target and over new nodes only, an import SHALL emit nodes within these bounds:

- at most four levels below the target;
- at most 10 new children per parent, counted across calls;
- at most 200 new nodes in total.

Nodes beyond a bound SHALL be dropped, not rejected. A call SHALL be dropped silently when its parent was dropped or descends from a dropped node. A call left with no children SHALL emit no op. A target's existing children SHALL NOT count toward any bound.

#### Scenario: Fifth level dropped

- **WHEN** the model adds children under a new node four levels below the target
- **THEN** that call emits no op and the import continues

#### Scenario: Per-parent import overflow

- **WHEN** the model gives the target 12 new children across its calls
- **THEN** only the first 10 are emitted

#### Scenario: Total import bound

- **WHEN** the model offers 250 new nodes within the depth and per-parent bounds
- **THEN** only the first 200 new nodes are emitted and the stream ends with `done`

#### Scenario: Existing children do not count

- **WHEN** a node-scope import targets a node with 8 existing children and the model adds 10 new children
- **THEN** all 10 new children are emitted

### Requirement: The pasted text is neither stored nor logged

The route SHALL NOT read or write any stored map, and SHALL NOT persist the pasted text, the title or the outline anywhere. No log entry written while serving the request, including the failure log of an unexpected 500, SHALL contain the pasted text, the title or any node text.

#### Scenario: Stateless import

- **WHEN** an import request completes
- **THEN** no map record has been read, created or modified, and no database row contains the pasted text

#### Scenario: Pasted text absent from logs

- **WHEN** an import whose text contains a unique marker string completes, and another fails with `provider-error`
- **THEN** no log line captured during either request contains the marker

### Requirement: Import published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/import` with all of the following:

- its request body;
- the JSON error responses 400, 401, 413 and 415;
- 503 with the codes `ai-unavailable` and `provider-settings-unavailable`;
- the event-stream response, described the same way as Generate's, with `context-too-large` among the `error` codes.

It SHALL NOT describe a 429 response. `smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases. The key-route inventory in `constraints.yaml` SHALL list the route as covered by smoke.

#### Scenario: Import contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/import` with every listed response, no 429, and `context-too-large` among the stream error codes, and matches the document

#### Scenario: Import smoke against the verification server

- **WHEN** `pnpm smoke` runs against the server started with `pnpm dev:bg`
- **THEN** the import 401 and 400 cases answer as specified and the 200 case streams from the mock provider with no real provider call
