## MODIFIED Requirements

### Requirement: Published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/generate` with all of the following:

- its request body;
- its JSON error responses: 400, 401, 413, 415, 429 with code `quota-exceeded`, and 503 with codes `ai-unavailable` and `provider-settings-unavailable`;
- its event-stream response, including the `source` field of `error` events.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases. The key-route inventory SHALL mark the route as covered by smoke.

#### Scenario: Contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/generate` with the 429 `quota-exceeded` response, both 503 codes and the error event's `source`, and matches the document

#### Scenario: Smoke against the verification server

- **WHEN** `pnpm smoke` runs against the server started by `pnpm dev:bg`, with any local `.env` and any stored user provider configuration
- **THEN** the 200 case streams from the mock provider and no real provider is called

## ADDED Requirements

### Requirement: Generate answers 429 over the daily quota

After the JSON, session, body-size, validation and provider-resolution checks, a platform-source Generate request over the user's daily quota (`ai-daily-quota`) SHALL answer 429 `{ "error": "quota-exceeded" }` as JSON, before any provider call. A user-source request SHALL never answer 429.

#### Scenario: Over quota

- **WHEN** a signed-in user at the daily limit posts a valid topic with the mock provider configured
- **THEN** the response is 429 `quota-exceeded` JSON and no provider is called

#### Scenario: Validation first

- **WHEN** the same user posts a blank topic
- **THEN** the response is 400 `invalid-input`, not 429
