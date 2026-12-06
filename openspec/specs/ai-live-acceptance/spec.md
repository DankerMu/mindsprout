# ai-live-acceptance Specification

## Purpose

Allow the owner's real provider key in exactly two opt-in local Playwright modes: `pnpm e2e:live` verifies M3's latency acceptance through the platform provider, and `pnpm e2e:live:user` proves one user provider configuration end to end. Every other test, check and CI job stays on the mock provider.

## Requirements

### Requirement: Default verification never calls a real provider

The following SHALL never call a real provider, whatever the local `.env` contains: unit, integration and contract tests; `pnpm smoke` against the `pnpm dev:bg` verification server; and the default `pnpm e2e` run. Servers started for verification SHALL run with the mock provider. The live spec SHALL NOT be collected by the default e2e run, so the run reports no skipped test.

#### Scenario: Default e2e

- **WHEN** `pnpm e2e` runs without `E2E_AI_LIVE`
- **THEN** the e2e server uses the mock provider, the live spec is not in the run's test list, and no test is reported as skipped

#### Scenario: Verification server ignores the configured provider

- **WHEN** `.env` configures a real provider and `pnpm dev:bg` starts the verification server
- **THEN** the server runs with the mock provider

### Requirement: Live mode is opt-in and local only

The live spec SHALL be collected and run only when `E2E_AI_LIVE=1`. In that mode, the e2e server SHALL use the AI configuration from the local `.env`, except that a variable already set in the process environment SHALL win over `.env`. When `E2E_AI_LIVE=1` and `CI=true` are both set, the e2e server SHALL refuse to start and exit non-zero before any server or provider starts. A guardrail test SHALL prove this refusal on every pull request.

#### Scenario: Live under CI refused

- **WHEN** `E2E_AI_LIVE=1` and `CI=true`
- **THEN** the e2e server exits non-zero before starting and no provider is called

#### Scenario: Process environment wins in live mode

- **WHEN** `E2E_AI_LIVE=1`, `AI_PROVIDER=mock` is set in the process environment and `.env` sets another provider
- **THEN** the e2e server runs with the mock provider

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
