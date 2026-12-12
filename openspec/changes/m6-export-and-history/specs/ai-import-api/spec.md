## MODIFIED Requirements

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
