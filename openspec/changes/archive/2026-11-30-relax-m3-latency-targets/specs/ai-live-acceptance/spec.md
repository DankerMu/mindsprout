# ai-live-acceptance Specification Delta

## MODIFIED Requirements

### Requirement: Live spec checks the M3 latency acceptance

The live spec SHALL generate once from a fixed topic on a new map and SHALL assert all of the following:

- the first generated node is visible within 8 seconds of submitting;
- the generation completes without an error notice within 15 seconds of submitting;
- at least one node lies two levels below the primary root;
- no node lies deeper than two levels below the primary root.

#### Scenario: Live run with the platform default

- **WHEN** the live spec runs with `AI_PROVIDER=anthropic`, dmxapi's Anthropic-native base URL and `deepseek-v4.1-flash-1017`
- **THEN** it passes only if the first node appears in under 8 seconds and the three-layer generation completes in under 15 seconds

#### Scenario: Live run with each adapter

- **WHEN** the live spec runs once with `AI_PROVIDER=openai-compatible` and once with a Claude model through the Anthropic-native endpoint
