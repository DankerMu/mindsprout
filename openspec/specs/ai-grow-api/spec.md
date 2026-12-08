# ai-grow-api Specification

## Purpose

Publish node-level Grow as one authenticated, stateless HTTP endpoint that streams validated TreeOps to the editor as server-sent events.

## Requirements

### Requirement: Grow accepts only JSON from a signed-in session

`POST /api/ai/grow` SHALL answer 415 to any content type other than `application/json`. It SHALL then verify the session itself, before reading the body:

- without a valid session it SHALL answer 401 `unauthenticated`;
- a present Session binding header that differs from the session's exact username, including an empty one, SHALL also answer 401.

No provider SHALL be called and no quota SHALL be counted in any of these cases.

#### Scenario: Form-encoded body

- **WHEN** a request posts `application/x-www-form-urlencoded`
- **THEN** the response is 415 and no provider is called

#### Scenario: Signed out

- **WHEN** a request without a session cookie posts a valid body
- **THEN** the response is 401 `unauthenticated` and no provider is called

#### Scenario: Binding mismatch

- **WHEN** a signed-in user's request carries a Session binding for a different username
- **THEN** the response is 401 `unauthenticated` and no provider is called

#### Scenario: Empty binding

- **WHEN** a signed-in user's request carries an empty Session binding header
- **THEN** the response is 401 `unauthenticated` and no provider is called

### Requirement: Grow JSON body is byte-bounded at 1 MiB

After the JSON and session checks, the route SHALL reject a body larger than 1048576 bytes with 413 `{ "error": "too-large" }`, before provider resolution, quota or provider work. The limit SHALL cover both the declared `content-length` and the bytes actually streamed. A body of exactly 1048576 bytes SHALL continue to validation.

#### Scenario: Declared overflow

- **WHEN** a signed-in user posts JSON with a declared content length of 1048577 bytes
- **THEN** the response is 413 `too-large`, the body is not read, and no provider is resolved or called

#### Scenario: Chunked overflow

- **WHEN** a signed-in user streams more than 1048576 bytes without a truthful declaration
- **THEN** the response is 413 `too-large`

#### Scenario: Validation at the limit

- **WHEN** a signed-in user posts exactly 1048576 bytes that fail the body schema, or malformed UTF-8
- **THEN** the response is 400 `invalid-input`, not 413, and no provider is called

### Requirement: Grow request body is validated before streaming

The body SHALL be a JSON object with exactly `action`, `targetId`, `title` and `roots`:

- `action` SHALL be one of `expand`, `reframe`, `condense` or `examples`.
- `title` SHALL be a string.
- `roots` SHALL be a non-empty array of outline nodes. Each outline node SHALL be an object with exactly `id` (a non-empty string), `text` (a string) and `children` (an array of outline nodes).
- Every `id` SHALL be unique across the whole forest.
- `targetId` SHALL name a node of the forest.
- When `action` is `condense`, the target SHALL have at least two children.

There SHALL be no depth limit: a body that meets these rules SHALL be accepted at any nesting depth within the byte bound. Any other body, including malformed JSON or UTF-8, SHALL answer 400 `invalid-input` at any nesting depth, and never 500. No provider SHALL be called and no quota SHALL be counted.

#### Scenario: Unknown target

- **WHEN** `targetId` names no node in `roots`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Duplicate id

- **WHEN** two outline nodes share an id
- **THEN** the response is 400 `invalid-input`

#### Scenario: Note field sent

- **WHEN** an outline node carries a `note` field
- **THEN** the response is 400 `invalid-input`

#### Scenario: Condense on one child

- **WHEN** `action` is `condense` and the target has one child
- **THEN** the response is 400 `invalid-input`

#### Scenario: Deep valid nesting

- **WHEN** a valid body under 1 MiB nests outline nodes 20000 levels deep and targets the deepest node with `expand`
- **THEN** the response is 200 and streams from the mock to `done`, not 500

#### Scenario: Deep invalid nesting

- **WHEN** a body under 1 MiB nests outline nodes 20000 levels deep with a duplicate id at the deepest level
- **THEN** the response is 400 `invalid-input`, not 500

### Requirement: Grow resolves its provider like Generate

After validation, the route SHALL resolve the provider exactly as Generate does (`ai-provider` "The provider is resolved per user without fallback"):

- When neither a platform provider nor a user configuration exists, it SHALL answer 503 `ai-unavailable`.
- When the user's configuration cannot be used, it SHALL answer 503 `provider-settings-unavailable`.
- Body validation SHALL take precedence over both answers.

#### Scenario: AI disabled

- **WHEN** `AI_PROVIDER` is unset, the user has no configuration, and the user posts a valid body
- **THEN** the response is 503 `ai-unavailable`

#### Scenario: Unusable user configuration

- **WHEN** a signed-in user whose stored key cannot be decrypted posts a valid body
- **THEN** the response is 503 `provider-settings-unavailable` and no provider is called

### Requirement: Grow answers 429 over the daily quota

After the JSON, session, body-size, validation and provider-resolution checks, a platform-source Grow request over the user's daily quota (`ai-daily-quota`) SHALL answer 429 `{ "error": "quota-exceeded" }` as JSON, before any provider call. An admitted platform-source Grow request SHALL be counted under the mode `grow`. A user-source request SHALL never answer 429.

#### Scenario: Grow over quota

- **WHEN** a signed-in user at the daily limit posts a valid Grow body with the mock provider configured
- **THEN** the response is 429 `quota-exceeded` JSON and no provider is called

#### Scenario: Grow validation first

- **WHEN** the same user posts a body whose `targetId` names no node
- **THEN** the response is 400 `invalid-input`, not 429

#### Scenario: Counted as grow

- **WHEN** a signed-in user below the limit posts a valid Grow body with the mock provider configured
- **THEN** the user's `grow` count for today increases by one and the `generate` count is unchanged

### Requirement: Grow streams op events and exactly one terminal event

A valid, admitted request SHALL answer 200 with content type `text/event-stream` and `cache-control: no-store`. The event framing SHALL be identical to Generate's: zero or more `op` events, each carrying one TreeOp, then exactly one terminal event. The terminal event SHALL be either `done` with data `{}`, or `error` with data `{"code","message","source"}`, using the same codes, fixed messages and `source` values as Generate.

When the client disconnects before the terminal event, the server SHALL abort the provider call. The route SHALL NOT read or write any stored map.

#### Scenario: Mock expand streams to done

- **WHEN** a signed-in user posts `expand` for a target with the mock provider
- **THEN** the response streams one `add_children` op targeting `targetId` with 3 children, then `done`

#### Scenario: Mock condense streams its ops

- **WHEN** a signed-in user posts `condense` for a target with three children
- **THEN** the stream carries one `update_node` for the first child, then `delete_node` for the second and third children, then `done`

#### Scenario: Stateless

- **WHEN** a Grow request completes
- **THEN** no map record has been read, created or modified by the request

#### Scenario: Browser stops the request

- **WHEN** the client aborts after the first op event
- **THEN** the provider call observes the abort and no further provider work is done

### Requirement: Grow published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/grow` with all of the following:

- its request body;
- the JSON error responses 400, 401, 413, 415 and 429 `quota-exceeded`;
- 503 with the codes `ai-unavailable` and `provider-settings-unavailable`;
- the event-stream response, described the same way as Generate's.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases. Under the shared `AI_DAILY_QUOTA=1` smoke server, the 200 case SHALL use a distinct freshly registered Grow user so a prior Generate user's exhausted budget cannot mask the success path; its earlier 401 and 400 requests SHALL remain uncounted. The key-route inventory in `constraints.yaml` SHALL list the route as covered by smoke.

#### Scenario: Contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/grow` with every listed response and matches the document

#### Scenario: Smoke against the verification server

- **WHEN** `pnpm smoke` runs against the server started with `AI_DAILY_QUOTA=1 pnpm dev:bg`, and a distinct fresh Grow user posts the 401, 400 and then first valid `expand` request
- **THEN** the 401 and 400 cases remain uncounted, and the grow 200 case streams from the mock provider with no real provider call
