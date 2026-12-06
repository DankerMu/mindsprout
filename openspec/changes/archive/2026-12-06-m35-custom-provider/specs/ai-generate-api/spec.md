## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Unconfigured AI answers 503

When no provider is configured for the signed-in user (no platform provider and no stored user configuration), a JSON request with a valid body SHALL answer 503 with error code `ai-unavailable` as JSON.

#### Scenario: AI disabled

- **WHEN** `AI_PROVIDER` is unset, the user has no provider configuration, and the user posts a valid body
- **THEN** the response is 503 `ai-unavailable`

#### Scenario: User configuration without a platform provider

- **WHEN** `AI_PROVIDER` is unset and the user has a usable provider configuration
- **THEN** the response is 200 `text/event-stream` from the user's provider

### Requirement: Success streams op events and exactly one terminal event

A valid, authenticated request with a resolved provider SHALL answer 200 with content type `text/event-stream` and `cache-control: no-store`. The stream SHALL carry zero or more `op` events, each whose data is one TreeOp. It SHALL end with exactly one terminal event:

- `done` with data `{}`; or
- `error` with data `{"code","message","source"}`, where:
  - `code` is one of `timeout`, `provider-error`, `invalid-output` or `refused`;
  - `message` is a fixed diagnostic text for that code;
  - `source` is `platform` or `user`, the source of the provider that failed.

The route SHALL NOT read or write any stored map.

#### Scenario: Mock generation streams to done

- **WHEN** a signed-in user posts a valid topic with the mock provider configured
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

### Requirement: Published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/generate` with all of the following:

- its request body;
- its JSON error responses: 400, 401, 415, and 503 with codes `ai-unavailable` and `provider-settings-unavailable`;
- its event-stream response, including the `source` field of `error` events.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases. The key-route inventory SHALL mark the route as covered by smoke.

#### Scenario: Contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/generate` with both 503 codes and the error event's `source`, and matches the document

#### Scenario: Smoke against the verification server

- **WHEN** `pnpm smoke` runs against the server started by `pnpm dev:bg`, with any local `.env` and any stored user provider configuration
- **THEN** the 200 case streams from the mock provider and no real provider is called
