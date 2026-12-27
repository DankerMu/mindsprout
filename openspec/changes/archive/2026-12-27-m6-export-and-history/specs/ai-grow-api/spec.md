## MODIFIED Requirements

### Requirement: Grow streams op events and exactly one terminal event

A valid, admitted request SHALL answer 200 with content type `text/event-stream` and `cache-control: no-store`. The event framing SHALL be identical to Generate's: zero or more `op` events, each carrying one TreeOp, then exactly one terminal event. The terminal event SHALL be either `done` with data `{ "truncated": <boolean> }`, or `error` with data `{"code","message","source"}`, using the same codes, fixed messages and `source` values as Generate.

`truncated` SHALL follow the rule of Generate's `done` (`ai-generate-api` "Success streams op events and exactly one terminal event"): always present, the only field, and `true` exactly when the attempt that completed the request reported truncation (`ai-provider` "An attempt reports whether a cap dropped a node").

When the client disconnects before the terminal event, the server SHALL abort the provider call. The route SHALL NOT read or write any stored map.

#### Scenario: Mock expand streams to done

- **WHEN** a signed-in user posts `expand` for a target with the mock provider
- **THEN** the response streams one `add_children` op targeting `targetId` with 3 children, then `done` with data `{"truncated":false}`

#### Scenario: Mock condense streams its ops

- **WHEN** a signed-in user posts `condense` for a target with three children
- **THEN** the stream carries one `update_node` for the first child, then `delete_node` for the second and third children, then `done` with data `{"truncated":false}`

#### Scenario: Expand over the child cap

- **WHEN** the resolved provider's model offers 9 children in its `expand` call
- **THEN** the stream carries one `add_children` op with the first 7 children, then `done` with data `{"truncated":true}`

#### Scenario: Stateless

- **WHEN** a Grow request completes
- **THEN** no map record has been read, created or modified by the request

#### Scenario: Browser stops the request

- **WHEN** the client aborts after the first op event
- **THEN** the provider call observes the abort and no further provider work is done
