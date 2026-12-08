## MODIFIED Requirements

### Requirement: Published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/generate` with all of the following:

- its request body;
- its JSON error responses: 400, 401, 413, 415, 429 with code `quota-exceeded`, and 503 with codes `ai-unavailable` and `provider-settings-unavailable`;
- its event-stream response, including the `source` field of `error` events.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases, followed by a second valid request from the same fresh user answering 429 when the smoke server runs with `AI_DAILY_QUOTA=1`. Both local verification and the CI smoke server startup SHALL supply that limit. The key-route inventory SHALL mark the route as covered by smoke.

#### Scenario: Contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/generate` with the 429 `quota-exceeded` response, both 503 codes and the error event's `source`, and matches the document

#### Scenario: Smoke against the verification server

- **WHEN** `pnpm smoke` runs against a server started with `AI_DAILY_QUOTA=1 pnpm dev:bg`, with any local `.env` and any stored user provider configuration, in both local verification and CI
- **THEN** the 401 and blank-topic 400 cases run before the first valid request; that first valid request streams the existing exact mock-provider 200 SSE with no real provider call, and the same fresh user's second valid Generate answers exactly 429 `{ "error": "quota-exceeded" }`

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

## ADDED Requirements

### Requirement: Generate answers 429 over the daily quota

After the JSON, session, body-size, validation and provider-resolution checks, a platform-source Generate request over the user's daily quota (`ai-daily-quota`) SHALL answer 429 `{ "error": "quota-exceeded" }` as JSON, before any provider call. A user-source request SHALL never answer 429.

#### Scenario: Over quota

- **WHEN** a signed-in user at the daily limit posts a valid topic with the mock provider configured
- **THEN** the response is 429 `quota-exceeded` JSON and no provider is called

#### Scenario: Validation first

- **WHEN** the same user posts a blank topic
- **THEN** the response is 400 `invalid-input`, not 429
