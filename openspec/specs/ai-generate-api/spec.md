# ai-generate-api Specification

## Purpose

Publish topic generation as one authenticated, stateless HTTP endpoint that streams validated TreeOps to the editor as server-sent events.

## Requirements

### Requirement: Generate accepts only JSON

`POST /api/ai/generate` SHALL answer 415 to any content type other than `application/json`, before any provider call, like every other non-GET API route.

#### Scenario: Form-encoded body

- **WHEN** a request posts `application/x-www-form-urlencoded`
- **THEN** the response is 415 and no provider is called

### Requirement: Generate requires a signed-in session

The route SHALL verify the session itself before reading the body. Without a valid session it SHALL answer 401 with error code `unauthenticated`. A present Session binding header that differs from the session's exact username, including an empty one, SHALL also answer 401. No provider SHALL be called in either case.

#### Scenario: Signed out

- **WHEN** a request without a session cookie posts a valid body
- **THEN** the response is 401 `unauthenticated` JSON and no provider is called

#### Scenario: Binding mismatch

- **WHEN** a signed-in user's request carries a Session binding for a different username
- **THEN** the response is 401 `unauthenticated` and no provider is called

#### Scenario: Empty binding

- **WHEN** a signed-in user's request carries an empty Session binding header
- **THEN** the response is 401 `unauthenticated` and no provider is called

### Requirement: Request body is validated before streaming

The body SHALL be a JSON object with exactly `topic` and `rootId`. `topic` SHALL be a string of at most 200 UTF-16 code units, counted on the string as sent, that is not blank after trimming. `rootId` SHALL be a non-empty string. Any other body SHALL answer 400 `invalid-input` JSON without calling a provider.

#### Scenario: Blank topic

- **WHEN** a signed-in user posts `{"topic":"   ","rootId":"r1"}`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Longest topic accepted

- **WHEN** the topic is exactly 200 code units long
- **THEN** the request is accepted

#### Scenario: Oversized topic

- **WHEN** the topic is 201 code units long
- **THEN** the response is 400 `invalid-input`

#### Scenario: Unknown field

- **WHEN** the body carries an extra field
- **THEN** the response is 400 `invalid-input`

### Requirement: Unconfigured AI answers 503

When no provider is configured for the signed-in user (no platform provider and no stored user configuration), a JSON request with a valid body SHALL answer 503 with error code `ai-unavailable` as JSON.

#### Scenario: AI disabled

- **WHEN** `AI_PROVIDER` is unset, the user has no provider configuration, and the user posts a valid body
- **THEN** the response is 503 `ai-unavailable`

#### Scenario: User configuration without a platform provider

- **WHEN** `AI_PROVIDER` is unset and the user has a usable provider configuration
- **THEN** the response is 200 `text/event-stream` from the user's provider

### Requirement: Generate answers 429 over the daily quota

After the JSON, session, body-size, validation and provider-resolution checks, a platform-source Generate request over the user's daily quota (`ai-daily-quota`) SHALL answer 429 `{ "error": "quota-exceeded" }` as JSON, before any provider call. A user-source request SHALL never answer 429.

#### Scenario: Over quota

- **WHEN** a signed-in user at the daily limit posts a valid topic with the mock provider configured
- **THEN** the response is 429 `quota-exceeded` JSON and no provider is called

#### Scenario: Validation first

- **WHEN** the same user posts a blank topic
- **THEN** the response is 400 `invalid-input`, not 429

### Requirement: Success streams op events and exactly one terminal event

A valid, authenticated request with a resolved provider that has passed the daily-quota check (`ai-daily-quota`) SHALL answer 200, with content type `text/event-stream` and `cache-control: no-store`. The stream SHALL carry zero or more `op` events, each of whose data is one TreeOp. It SHALL end with exactly one terminal event:

- `done` with data `{}`; or
- `error` with data `{"code","message","source"}`, where:
  - `code` is one of `timeout`, `provider-error`, `invalid-output` or `refused`;
  - `message` is a fixed diagnostic text for that code;
  - `source` is `platform` or `user`, the source of the provider that failed.

The route SHALL NOT read or write any stored map.

#### Scenario: Mock generation streams to done

- **WHEN** a signed-in user below the daily limit posts a valid topic with the mock provider configured
- **THEN** the response streams 5 `op` events followed by one `done` event

#### Scenario: Error after partial output

- **WHEN** the mock provider is asked for `mock:error-after-2`
- **THEN** the stream carries 2 `op` events, then one `error` event with code `provider-error` and source `platform`, and no `done`

#### Scenario: Error from a user configuration

- **WHEN** a generation using the user's configuration fails with `provider-error`
- **THEN** the terminal `error` event carries `source: "user"`

#### Scenario: Stateless

- **WHEN** a generation completes
- **THEN** no map record has been read, created or modified by the request

### Requirement: Client disconnect aborts the provider call

When the client disconnects before the terminal event, the server SHALL abort the provider call and stop producing events.

#### Scenario: Browser stops the request

- **WHEN** the client aborts its request after the first op event
- **THEN** the provider call observes the abort and no further provider work is done

### Requirement: Published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/generate` with all of the following:

- its request body;
- its JSON error responses: 400, 401, 413, 415, 429 with code `quota-exceeded`, and 503 with codes `ai-unavailable` and `provider-settings-unavailable`;
- its event-stream response, including the `source` field of `error` events.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases, followed by a second valid request from the same fresh user answering 429 when the smoke server runs with `AI_DAILY_QUOTA=1`. The documented `pnpm dev:bg` verification-server startup SHALL supply `AI_DAILY_QUOTA=1` to its child when the process-environment value is unset or empty, and SHALL preserve an explicitly supplied nonempty process-environment value. The key-route inventory SHALL mark the route as covered by smoke.

#### Scenario: Contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/generate` with the 429 `quota-exceeded` response, both 503 codes and the error event's `source`, and matches the document

#### Scenario: Smoke against the verification server

- **WHEN** `pnpm smoke` runs against a server started with the documented `pnpm dev:bg` command and its child receives `AI_DAILY_QUOTA=1` because the process value was unset, empty, or explicitly `1`, with any local `.env` and any stored user provider configuration, in both local verification and CI
- **THEN** the 401 and blank-topic 400 cases run before the first valid request; that first valid request streams the existing exact mock-provider 200 SSE with no real provider call, and the same fresh user's second valid Generate answers exactly 429 `{ "error": "quota-exceeded" }`

#### Scenario: Explicit smoke quota is preserved

- **WHEN** a caller starts the verification server with a nonempty process-environment `AI_DAILY_QUOTA`
- **THEN** the server child receives that exact value instead of the default quota of 1

### Requirement: Generate JSON body is byte-bounded

After the existing JSON and session checks, `POST /api/ai/generate` SHALL reject a body larger than 16384 bytes with 413 `{ "error": "too-large" }`, before provider resolution or provider work. The limit SHALL cover both declared `content-length` and actual streamed bytes. Exactly 16384 bytes SHALL continue to the existing body schema; malformed UTF-8 or JSON SHALL retain 400 `invalid-input`, and 401/415 ordering SHALL remain unchanged. The published OpenAPI contract SHALL describe this 413 response.

#### Scenario: Declared overflow before provider resolution

- **WHEN** a signed-in user posts JSON with declared content length 16385 bytes
- **THEN** the response is 413 `too-large`, the body is not read, and neither provider resolution nor provider work occurs

#### Scenario: Chunked overflow before provider resolution

- **WHEN** a signed-in user streams more than 16384 bytes without a truthful oversized declaration
- **THEN** the response is 413 `too-large` and neither provider resolution nor provider work occurs

#### Scenario: Existing validation at the limit

- **WHEN** a signed-in user posts exactly 16384 bytes that fail the existing body schema, or malformed UTF-8
- **THEN** the response is 400 `invalid-input`, not 413, and no provider is called

### Requirement: Unusable user configuration answers 503

When the signed-in user's provider configuration cannot be used (`provider-settings-unavailable` in `ai-provider`), a JSON request with a valid body SHALL answer 503 with error code `provider-settings-unavailable` as JSON, before any provider call. Body validation SHALL still take precedence.

#### Scenario: Key cannot be decrypted

- **WHEN** a signed-in user whose stored key cannot be decrypted posts a valid body
- **THEN** the response is 503 `provider-settings-unavailable`, and no provider is called

#### Scenario: Secret removed after saving

- **WHEN** the encryption secret is unset and a signed-in user with a stored configuration posts a valid body
- **THEN** the response is 503 `provider-settings-unavailable`

#### Scenario: Invalid body first

- **WHEN** the same user posts a blank topic
- **THEN** the response is 400 `invalid-input`
