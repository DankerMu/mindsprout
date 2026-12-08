# Spec Delta

## MODIFIED Requirements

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
