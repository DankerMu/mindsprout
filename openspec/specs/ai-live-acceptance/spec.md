# ai-live-acceptance Specification

## Purpose

Allow the owner's real provider key in exactly two opt-in local Playwright modes: `pnpm e2e:live` runs one generation (with M3's latency acceptance), one 展开, one import and one chat turn through the platform provider, and `pnpm e2e:live:user` proves one user provider configuration end to end. Every other test, check and CI job stays on the mock provider.

## Requirements

### Requirement: Default verification never calls a real provider

The following SHALL never call a real provider, whatever the local `.env` contains and whatever user provider configurations are stored:

- unit, integration and contract tests;
- `pnpm smoke` against the `pnpm dev:bg` verification server;
- the default `pnpm e2e` run.

Servers started for verification SHALL run with the mock provider. The mock SHALL override stored user configurations, both for generation and for the connection test. The live specs SHALL NOT be collected by the default e2e run, so the run reports no skipped test.

#### Scenario: Default e2e

- **WHEN** `pnpm e2e` runs without `E2E_AI_LIVE`
- **THEN** the e2e server uses the mock provider, no live spec is in the run's test list, and no test is reported as skipped

#### Scenario: Verification server ignores the configured provider

- **WHEN** `.env` configures a real provider and `pnpm dev:bg` starts the verification server
- **THEN** the server runs with the mock provider

#### Scenario: Stored user configuration under the mock

- **WHEN** a user with a stored configuration pointing at a real endpoint generates and tests on a verification server
- **THEN** the generation streams mock ops, the test answers `ok`, and no request reaches the endpoint

### Requirement: Live mode is opt-in and local only

The platform live spec SHALL be collected and run only when `E2E_AI_LIVE=1`. The user-provider live spec SHALL be collected and run only when `E2E_AI_LIVE=user`.

- **Platform live mode.** With `E2E_AI_LIVE=1`, the e2e server SHALL use the AI configuration from the local `.env`. A variable already set in the process environment SHALL win over `.env`.
- **User-provider live mode.** Its `AI_PROVIDER` rule is the one in "User-provider live mode proves a user configuration".
- **CI refusal.** When `E2E_AI_LIVE` is non-empty and `CI=true` is set, the e2e server SHALL refuse to start and exit non-zero before any server or provider starts.
- **Guardrail.** A guardrail test SHALL prove this refusal for both live modes on every pull request.

#### Scenario: Live under CI refused

- **WHEN** `E2E_AI_LIVE=1` or `E2E_AI_LIVE=user`, and `CI=true`
- **THEN** the e2e server exits non-zero before starting, and no provider is called

#### Scenario: Process environment wins in live mode

- **WHEN** `E2E_AI_LIVE=1`, `AI_PROVIDER=mock` is set in the process environment, and `.env` sets another provider
- **THEN** the e2e server runs with the mock provider

### Requirement: User-provider rehearsal diagnostics and success evidence remain truthful

A user-provider rehearsal SHALL report fixed phase labels for configuration/generation and cleanup failures without replacing a primary label or exposing raw exception/configuration values. Success evidence SHALL use a run-specific path and SHALL be captured and reported only after primary work, cleanup and final request-count assertions all pass. A failed rehearsal SHALL NOT present an earlier image as current success evidence.

#### Scenario: Primary and cleanup both fail

- **WHEN** configuration or generation fails and cleanup also fails
- **THEN** the diagnostic contains both fixed phase labels in execution order and contains none of the raw errors or configuration values

#### Scenario: Screenshot capture fails

- **WHEN** primary work, cleanup and final assertions succeed but screenshot capture fails
- **THEN** the diagnostic is a fixed evidence-capture label and no success-evidence path is reported

#### Scenario: Primary failure with screenshot failure armed

- **WHEN** configuration fails and a screenshot failure is armed for any incorrectly attempted capture
- **THEN** the primary fixed label survives, no evidence-capture label or path replaces it, no image is published and no raw exception/configuration value appears

#### Scenario: Cleanup alone fails

- **WHEN** primary work succeeds but cleanup alone fails
- **THEN** only the fixed cleanup label is reported, cleanup was attempted and no success-evidence path or image is published

#### Scenario: Final request-count assertion fails

- **WHEN** otherwise successful work and cleanup produce a genuine final request-count mismatch
- **THEN** the assertion fails before publication and no success-evidence path or image is published

#### Scenario: Failure follows a successful rehearsal

- **WHEN** a successful rehearsal has published an image and a later rehearsal fails before publication
- **THEN** the later run reports no current success-evidence path, creates no replacement image and does not present the earlier path as its own evidence

#### Scenario: Successful publication

- **WHEN** primary work, cleanup and final request-count assertions all succeed in a mock rehearsal
- **THEN** one run-specific post-clear image exists and its unique path is printed only after those successes

### Requirement: E2E server encryption secret

The e2e server SHALL always set `PROVIDER_KEY_ENCRYPTION_SECRET` for its child, whatever `.env` contains:

- In the default mode it SHALL use a fixed, public, test-only value. That mode always uses the e2e server's own database, which only ever holds mock-run fake keys.
- In either live mode it SHALL use a fresh random 32-byte value per run, so a key saved during the run cannot be decrypted after the run ends.

#### Scenario: Default mode can save settings

- **WHEN** `pnpm e2e` runs with an `.env` that leaves the secret empty
- **THEN** the settings page reports `available: true`, and saving succeeds

#### Scenario: Live secret differs per run

- **WHEN** the e2e server starts twice with `E2E_AI_LIVE=user`
- **THEN** each child sees a different 32-byte secret, and neither is the default-mode value

### Requirement: User-provider live mode proves a user configuration

When `E2E_AI_LIVE=user`, the following SHALL hold:

- **E2E server.** It SHALL set the child's `AI_PROVIDER` to the starting process's own value, or to the empty value when the process has none. An `AI_PROVIDER` from `.env` SHALL never be used in this mode. Without a process value, a generation can only succeed through the user's configuration.
- **Spec selection.** Only the user-provider live spec SHALL be collected.
- **Configuration input.** The spec SHALL read the endpoint, key and model from `E2E_LIVE_USER_BASE_URL`, `E2E_LIVE_USER_API_KEY` and `E2E_LIVE_USER_MODEL`. When one is missing, it SHALL fail before any request, naming the variable. It SHALL never print the values.
- **Steps.** On `/settings` the spec SHALL choose `OpenAI 兼容`, fill the values, test the connection and save. It SHALL then generate once from a fixed topic on a new map. At the end it SHALL clear the configuration, whatever the outcome.
- **Assertions.** The spec SHALL assert:
  - the connection test shows `连接成功`;
  - the generation ends without any notice;
  - at least one node lies two levels below the primary root;
  - no node lies deeper than two levels below the primary root;
  - after clearing, the configuration reads `settings: null`;
  - unless the process sets `AI_PROVIDER=mock` (a rehearsal), the first-level node texts are not the mock skeleton's fixed texts.
- **Timings.** The spec SHALL record the first-node and completion timings without asserting them.
- **Run size.** One run SHALL make one connection test and one generation. The generation SHALL use its normal single retry before the first op, if needed, and no further attempts.

#### Scenario: Missing variable

- **WHEN** `E2E_AI_LIVE=user` and any one of `E2E_LIVE_USER_BASE_URL`, `E2E_LIVE_USER_API_KEY` or `E2E_LIVE_USER_MODEL` is unset
- **THEN** collection fails before any request, names the missing variable and prints neither supplied value

#### Scenario: .env cannot inject the mock

- **WHEN** `E2E_AI_LIVE=user`, the starting process has no `AI_PROVIDER`, and `.env` sets `AI_PROVIDER=mock`
- **THEN** the child runs with an empty `AI_PROVIDER`, so the platform provider is unset

#### Scenario: Rehearsal

- **WHEN** `E2E_AI_LIVE=user` and the starting process sets `AI_PROVIDER=mock`, with any values for the three variables
- **THEN** the walk completes against the mock, no request reaches the given endpoint, and the not-mock assertion is not applied

#### Scenario: Live run with a DeepSeek user configuration

- **WHEN** the owner runs the user-provider live mode with dmxapi's OpenAI-compatible endpoint, the owner's key and `deepseek-v4.1-flash-1017`, and no process `AI_PROVIDER`
- **THEN** the test shows `连接成功`, the generation reaches depth 2 with non-mock texts and no notice, and the configuration is cleared at the end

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

### Requirement: Dense generated targets are actionable before live Grow

The platform live spec SHALL make the persisted first first-level target actionable through an existing user-facing canvas convention before opening its context menu. A deterministic no-paid regression SHALL prove that the convention opens a dense target's context menu without issuing a Grow request. The response waiters SHALL remain armed before the menu action, and the Grow response budget SHALL remain 115 seconds.

#### Scenario: Dense target reproduction

- **GIVEN** a persisted independent fixture with one primary root, seven first-level nodes and 50 total nodes, matching the captured live failure's shape and target id
- **WHEN** the target actionability preparation and right-click run without any AI/provider request
- **THEN** the target's context menu opens and no `/api/ai/grow` request is sent

#### Scenario: No paid regression proof

- **WHEN** task 6.3 verifies the actionability fix
- **THEN** the unfixed direct right-click is RED on the deterministic dense fixture, the chosen convention is GREEN on that same fixture, and no paid provider call is used
