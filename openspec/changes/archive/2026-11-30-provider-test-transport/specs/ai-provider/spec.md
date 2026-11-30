# ai-provider Specification Delta

## ADDED Requirements

### Requirement: Provider adapter tests share one injected transport harness

Provider adapter unit tests SHALL drive each adapter through the one shared injected fetch transport, drain helper, id counter, request builder and tool-call builder in `tests/support/provider-transport.ts`. A test file SHALL NOT define its own copy of these helpers. Only wire-specific reply shapes, response builders and body builders SHALL remain in each adapter's test file. The shared transport SHALL record every request with its URL as a `URL`, answer turn n with the adapter's response for that turn, and throw when a turn has no fixture or was not requested.

#### Scenario: A new adapter test reuses the harness

- **WHEN** an adapter's unit test needs a scripted, per-turn fetch transport
- **THEN** it imports `transport` or `sequence` from `tests/support/provider-transport.ts` and passes its own `respond`, and the generic helpers are defined in that module only

#### Scenario: A turn with no fixture

- **WHEN** a sequenced transport is asked for a turn beyond its fixtures
- **THEN** the injected `fetch` throws `turn N has no fixture`, the attempt fails with the adapter's transport error, and the adapter test that relied on that turn fails
