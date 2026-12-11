## MODIFIED Requirements

### Requirement: Grow accepts only JSON from a signed-in session

`POST /api/ai/grow` SHALL answer 415 to any content type other than `application/json`. It SHALL then verify the session itself, before reading the body:

- without a valid session it SHALL answer 401 `unauthenticated`;
- a present Session binding header that differs from the session's exact username, including an empty one, SHALL also answer 401.

No provider SHALL be called in any of these cases.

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

After the JSON and session checks, the route SHALL reject a body larger than 1048576 bytes with 413 `{ "error": "too-large" }`, before provider resolution or provider work. The limit SHALL cover both the declared `content-length` and the bytes actually streamed. A body of exactly 1048576 bytes SHALL continue to validation.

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

There SHALL be no depth limit: a body that meets these rules SHALL be accepted at any nesting depth within the byte bound. Any other body, including malformed JSON or UTF-8, SHALL answer 400 `invalid-input` at any nesting depth, and never 500. No provider SHALL be called.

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

### Requirement: Grow published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/grow` with all of the following:

- its request body;
- the JSON error responses 400, 401, 413 and 415;
- 503 with the codes `ai-unavailable` and `provider-settings-unavailable`;
- the event-stream response, described the same way as Generate's.

The document SHALL NOT describe a 429 response for the route.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases. The key-route inventory in `constraints.yaml` SHALL list the route as covered by smoke.

#### Scenario: Contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/grow` with every listed response, has no 429 response for the route, and matches the document

#### Scenario: Smoke against the verification server

- **WHEN** `pnpm smoke` runs against the server started with `pnpm dev:bg`, and posts the Grow 401, 400 and then valid `expand` requests
- **THEN** the 401 and 400 cases answer as specified, and the grow 200 case streams from the mock provider with no real provider call

## REMOVED Requirements

### Requirement: Grow answers 429 over the daily quota

**Reason**: The daily quota is removed (design D2; `ai-daily-quota` is removed in this change).
**Migration**: A valid, admitted Grow request streams whatever the user's number of earlier requests, and nothing is counted under the mode `grow`. Platform spend is bounded by the provider-side spending cap on the platform key.
