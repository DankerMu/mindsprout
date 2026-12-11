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

After the Grow session ends, the spec SHALL create a second map and import a short fixed text through the empty-canvas form's 粘贴文本 mode. After the import ends, it SHALL open the 对话 panel on that map and send one chat message that asks for one concrete edit. It SHALL assert:

- the import produced at least one node below the primary root;
- the chat turn produced reply text or at least one edit;
- no notice appears before the import session ends or before the chat session ends.

A platform live run SHALL make exactly one generation, one 展开, one import and one chat turn, and SHALL NOT reach summary compaction. This sets no new latency threshold; the import and the chat turn have none. No Claude model is part of the live acceptance (owner decision, 2026-12-03).

#### Scenario: Live run with the platform default

- **WHEN** the platform live spec runs with `AI_PROVIDER=anthropic`, dmxapi's Anthropic-native base URL and `deepseek-v4.1-flash-1017`
- **THEN** it passes only if the first node appears in under 8 seconds, the three-layer generation completes in under 15 seconds, the following 展开 adds at least one child without an error notice, the import on the second map produces at least one node without a notice, and the chat turn produces reply text or an edit without a notice

#### Scenario: Live run over the OpenAI-compatible protocol

- **WHEN** the platform live spec runs with `AI_PROVIDER=openai-compatible`, dmxapi's OpenAI-compatible base URL and `deepseek-v4.1-flash-1017`
- **THEN** it passes only under the same thresholds and the same 展开, import and chat checks

#### Scenario: Keyless platform rehearsal

- **WHEN** `AI_PROVIDER=mock pnpm e2e:live` runs
- **THEN** the whole walk, generation, 展开, import and chat turn, completes against the mock provider and no request reaches a real provider
