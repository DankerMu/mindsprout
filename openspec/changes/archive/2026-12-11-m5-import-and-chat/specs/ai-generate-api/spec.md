## MODIFIED Requirements

### Requirement: Success streams op events and exactly one terminal event

A valid, authenticated request with a resolved provider SHALL answer 200, with content type `text/event-stream` and `cache-control: no-store`. The stream SHALL carry zero or more `op` events, each of whose data is one TreeOp. It SHALL end with exactly one terminal event:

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

## ADDED Requirements

### Requirement: Generate published contract matches

`schemas/openapi.yaml` SHALL describe `/api/ai/generate` with all of the following:

- its request body;
- its JSON error responses: 400, 401, 413, 415, and 503 with codes `ai-unavailable` and `provider-settings-unavailable`;
- its event-stream response, including the `source` field of `error` events.

The document SHALL NOT describe a 429 response for the route.

`smoke/api.hurl` SHALL exercise the 401, 400 and mock-provider 200 cases. The key-route inventory SHALL mark the route as covered by smoke.

#### Scenario: Contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/generate` with both 503 codes and the error event's `source`, has no 429 response for the route, and matches the document

#### Scenario: Smoke against the verification server

- **WHEN** `pnpm smoke` runs against a server started with the documented `pnpm dev:bg` command, with any local `.env` and any stored user provider configuration, in both local verification and CI
- **THEN** the 401 and blank-topic 400 cases run before the valid request, and the valid request streams the existing exact mock-provider 200 SSE with no real provider call

## REMOVED Requirements

### Requirement: Generate answers 429 over the daily quota

**Reason**: The daily quota is removed (design D2; `ai-daily-quota` is removed in this change).
**Migration**: A valid, admitted Generate request streams whatever the user's number of earlier requests. Platform spend is bounded by the provider-side spending cap on the platform key.

### Requirement: Published contract matches

**Reason**: Its 429 `quota-exceeded` response, the second smoke request and the `AI_DAILY_QUOTA=1` verification-server rules belong to the removed daily quota (design D2). OpenSpec refuses a MODIFIED block that drops the scenario `Explicit smoke quota is preserved`, so the requirement is replaced under a new header.
**Migration**: See "Generate published contract matches", which keeps the request body, the 400, 401, 413, 415 and 503 responses, the event-stream description and the 401, 400 and mock 200 smoke cases, without any 429 response.
