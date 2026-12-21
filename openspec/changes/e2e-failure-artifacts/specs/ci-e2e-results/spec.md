## MODIFIED Requirements

### Requirement: E2E result checking preserves failure and artifact contracts

Ordinary E2E assertion failure SHALL remain a failed E2E job and required aggregate. Runtime-result validation SHALL preserve workflow triggers, permissions, top-level concurrency group/cancellation, job identities and dependency handling. All checks passed SHALL retain if:always, its complete needs set and rejection of failed, cancelled or skipped jobs. UI evidence upload SHALL retain if:always, the ui-evidence artifact name, .run/ui-evidence/ path and if-no-files-found:ignore behavior, including after failure. When the E2E job fails, it SHALL also upload `test-results/` as the artifact `e2e-failure-artifacts`, with if:failure, if-no-files-found:ignore and a 7-day retention, so the trace, screenshot and error context of each failed test survive the run; an attempt of the job that succeeds SHALL NOT upload that artifact.

#### Scenario: Ordinary assertion failure

- **WHEN** an executed E2E assertion fails
- **THEN** its nonzero result remains authoritative, the required aggregate fails and available UI evidence upload is still attempted

#### Scenario: Failure artifacts survive a failed run

- **WHEN** an executed E2E assertion fails
- **THEN** the run's `e2e-failure-artifacts` artifact holds that test's `trace.zip`, failure screenshot and `error-context.md`

#### Scenario: A green run uploads no failure artifacts

- **WHEN** every E2E test passes in an attempt of the job
- **THEN** that attempt's `e2e-failure-artifacts` step is skipped and uploads nothing
