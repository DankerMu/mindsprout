## MODIFIED Requirements

### Requirement: Success streams op events and exactly one terminal event

A valid, authenticated request with a resolved provider SHALL answer 200, with content type `text/event-stream` and `cache-control: no-store`. The stream SHALL carry zero or more `op` events, each of whose data is one TreeOp. It SHALL end with exactly one terminal event:

- `done` with data `{ "truncated": <boolean> }`; or
- `error` with data `{"code","message","source"}`, where:
  - `code` is one of `timeout`, `provider-error`, `invalid-output` or `refused`;
  - `message` is a fixed diagnostic text for that code;
  - `source` is `platform` or `user`, the source of the provider that failed.

`truncated` SHALL be present in every `done` event and SHALL be the only field of its data. It SHALL be `true` exactly when the attempt that completed the request reported truncation (`ai-provider` "An attempt reports whether a cap dropped a node"), and `false` otherwise. An `error` event SHALL carry no `truncated` field.

`schemas/openapi.yaml` SHALL describe the data of `done` as an object whose only property is the required boolean `truncated`.

The route SHALL NOT read or write any stored map.

#### Scenario: Mock generation streams to done

- **WHEN** a signed-in user posts a valid topic with the mock provider configured
- **THEN** the response streams 5 `op` events followed by one `done` event with data `{"truncated":false}`

#### Scenario: Truncated generation

- **WHEN** the mock provider is asked for `mock:over-cap`
- **THEN** the stream carries at least one `op` event, then one `done` event with data `{"truncated":true}`

#### Scenario: Error after partial output

- **WHEN** the mock provider is asked for `mock:error-after-2`
- **THEN** the stream carries 2 `op` events, then one `error` event with code `provider-error` and source `platform`, and no `done`

#### Scenario: Error from a user configuration

- **WHEN** a generation using the user's configuration fails with `provider-error`
- **THEN** the terminal `error` event carries `source: "user"`

#### Scenario: Error after a dropped node carries no flag

- **WHEN** a generation drops a node at a cap and then fails with `provider-error`
- **THEN** the terminal event is `error` with exactly `code`, `message` and `source`, and no `done` follows

#### Scenario: Stateless

- **WHEN** a generation completes
- **THEN** no map record has been read, created or modified by the request

#### Scenario: Done schema in the published contract

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot describes the `done` data of `/api/ai/generate` with the required boolean `truncated` and no other property, and matches the document
