## MODIFIED Requirements

### Requirement: Mutation testing runs under the repository's pnpm layout

`pnpm mutation` SHALL load the Vitest runner under pnpm's isolated layout and write the HTML report to `reports/mutation/index.html`. Survivors SHALL remain advisory.

#### Scenario: Weekly mutation job

- **WHEN** the weekly mutation workflow runs
- **THEN** it uploads native reports and diagnostics per partition, and only a successful full run publishes the global `mutation-report` artifact

### Requirement: Full mutation completion is bounded and verifiable

The hosted workflow SHALL partition all configured sources into disjoint jobs on one commit. It SHALL keep the existing test selection policy, per-job worker concurrency, per-mutant timeout settings and advisory thresholds. Each worker SHALL have a bounded command and a larger job deadline. Each successful worker SHALL validate its nonempty native plan against final HTML and JSON, matching each unique id to its source and native terminal status. Global acceptance SHALL require every partition and match the total instrumented mutant count from a separate full initial run. Worker reports SHALL NOT claim global success.

#### Scenario: Full configured execution completes

- **WHEN** all workers finish successfully with reports for their assigned sources and the combined plan matches full instrumentation
- **THEN** the workflow reports the exact planned total, preserves the status counts and writes a summary under 1024 KiB

#### Scenario: Incomplete or mismatched report

- **WHEN** a partition is missing, duplicated, stale or failed, a source is misplaced, a report or plan is missing or empty, or a result is missing, duplicated, unexpected, bound to a wrong path, pending or unknown
- **THEN** the workflow rejects full completion

#### Scenario: Native tool-error status remains visible

- **WHEN** a mutant has a native RuntimeError result
- **THEN** the result retains that status and counts once
