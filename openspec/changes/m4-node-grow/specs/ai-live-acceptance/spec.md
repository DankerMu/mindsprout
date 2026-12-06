## MODIFIED Requirements

### Requirement: Platform live spec checks the latency acceptance

The platform live spec SHALL generate once from a fixed topic on a new map, and SHALL assert all of the following:

- the first generated node is visible within 8 seconds of submitting;
- the generation completes without an error notice within 15 seconds of submitting;
- at least one node lies two levels below the primary root;
- no node lies deeper than two levels below the primary root.

After the generation completes, the spec SHALL run 展开 once on the first first-level node, and SHALL assert:

- that node gains at least one new child;
- no error notice appears before the Grow session ends.

A platform live run SHALL make exactly one generation and one 展开; this sets no new latency threshold. No Claude model is part of the live acceptance (owner decision, 2026-12-03).

#### Scenario: Live run with the platform default

- **WHEN** the platform live spec runs with `AI_PROVIDER=anthropic`, dmxapi's Anthropic-native base URL and `deepseek-v4.1-flash-1017`
- **THEN** it passes only if the first node appears in under 8 seconds, the three-layer generation completes in under 15 seconds, and the following 展开 adds at least one child without an error notice

#### Scenario: Live run over the OpenAI-compatible protocol

- **WHEN** the platform live spec runs with `AI_PROVIDER=openai-compatible`, dmxapi's OpenAI-compatible base URL and `deepseek-v4.1-flash-1017`
- **THEN** it passes only under the same thresholds and the same 展开 check
