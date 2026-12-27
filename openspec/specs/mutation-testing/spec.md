# mutation-testing Specification

## Purpose

How `pnpm mutation` (Stryker, `stryker.config.mjs`) runs, locally and in the weekly advisory job.

## Requirements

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

### Requirement: Interrupted mutation retains diagnostic evidence

A mutation command failure or deadline termination SHALL remain nonzero even if log capture or artifact upload succeeds. The workflow SHALL stop its owned diagnostic sampler and attempt to upload available phase logs, process/resource samples, emitted mutation events and exit metadata even when no final score/report exists. Missing diagnostic artifacts SHALL be reported as failure; partial evidence SHALL never be described as a completed score.

#### Scenario: Bounded interruption

- **WHEN** the mutation command reaches its deadline before every planned mutant completes
- **THEN** the workflow fails, preserves the interruption status and uploads its available diagnostic artifacts without claiming a final score

#### Scenario: Failure before mutant execution

- **WHEN** initialization fails before the first mutation result
- **THEN** the workflow retains the failing phase and process exit evidence, cleans up its sampler and does not report mutation completion

#### Scenario: Command failure with otherwise usable reports

- **WHEN** the mutation command exits nonzero even though report files are present and usable
- **THEN** the command failure remains authoritative, available artifacts are retained as diagnostics, and the workflow does not claim accepted mutation completion

#### Scenario: Required diagnostic is missing

- **WHEN** a required diagnostic artifact is missing
- **THEN** the workflow fails explicitly, attempts to upload other available evidence, and does not claim successful completion

#### Scenario: Diagnostic cleanup is bounded to owned resources

- **WHEN** execution succeeds, fails before mutation or is interrupted by its deadline
- **THEN** the workflow stops and reaps its owned sampler without terminating an unrelated process

### Requirement: Mutation finalization artifacts agree on the terminal outcome

A caught finalization write failure SHALL preserve nonzero failure and invalidate accepted completion. Retained finalization diagnostics SHALL NOT retain a stale complete label. When recovery writes succeed, the terminal log SHALL identify diagnostics-only failure and the caught write error, and exit metadata SHALL agree. Successful finalization SHALL retain complete diagnostics and publish its accepted-completion marker last.

#### Scenario: Late terminal metadata or acceptance write fails once

- **WHEN** the terminal log has been written successfully and a one-shot filesystem failure occurs while writing terminal metadata or the accepted-completion marker
- **THEN** the invocation exits nonzero, the marker is absent, exit metadata is diagnostics-only with nonzero status, and the retained terminal log records the caught write error instead of complete

#### Scenario: Failure-log recovery cannot be written

- **WHEN** a late finalization write fails and writing its failure log also fails
- **THEN** the invocation remains nonzero without accepted completion or a retained stale complete terminal log

#### Scenario: Successful finalization publishes acceptance last

- **WHEN** finalization completes without a filesystem failure
- **THEN** the invocation exits zero, log and exit metadata indicate complete, and the accepted-completion marker is published after those diagnostics

### Requirement: Debug-level mutation runs initialize with the repository Vitest config

Enabling Stryker debug logging SHALL NOT change whether the Vitest runner initializes or which tests run. Logging the resolved Vitest configuration MUST tolerate circular and non-JSON values while still emitting the configuration content for diagnosis.

#### Scenario: Circular resolved Vitest config at debug level

- **WHEN** a mutation run starts with debug logging and the resolved Vitest config contains a circular reference such as `resolvedProjects[0].viteConfig.test`
- **THEN** runner initialization completes and the initial test run starts
- **AND** the debug log contains a `vitest final config:` message naming the top-level keys `root`, `include` and `resolvedProjects`
- **AND** an info-level run executes the same number of initial tests and logs no `vitest final config:` message

### Requirement: Collected runner errors are always reportable

Formatting a collected error for a mutation report SHALL NOT throw because the value cannot be converted with `String`; a value whose `name`, `message` or `stack` accessor itself throws is outside this guarantee (upstream parity). When a value cannot be converted with `String`, the formatter MUST return its `name: message` and stack when present, or the object tag otherwise, and the runner MUST return its original error result with every collected message.

#### Scenario: Unstringifiable value in the Vitest error set

- **WHEN** a Vitest run collects a null-prototype error-like value together with an ordinary `Error`
- **THEN** the runner returns an error result instead of throwing
- **AND** its error message contains the formatted null-prototype value and the ordinary error's message
- **AND** values that were already formattable produce the same text as before

### Requirement: Local run artifacts stay out of the mutation sandbox

Mutation runs SHALL exclude the root `.run/` and `.workplans/` run-artifact directories from Stryker's project files, so their presence in a local working root does not enter the sandbox. The mutated source set, mutant count and initial test set MUST be the same as in a clean checkout.

#### Scenario: Working root holds large local run artifacts

- **WHEN** `stryker run --dryRunOnly` runs in a working root whose gitignored `.run/` and `.workplans/` hold tens of thousands of files
- **THEN** the dry run completes without exhausting the heap, the sandbox contains neither directory, and the mutated-file, mutant and initial-test counts equal the clean-checkout baseline

### Requirement: Unit tests do not depend on the Vitest pool or the host timezone

Every unit test SHALL pass in any host timezone, under both the `forks` pool and the `threads` pool. Stryker's initial test run uses the `threads` pool. No unit test SHALL write `process.env.TZ` at runtime. The unit configuration SHALL fix the process timezone to UTC before any test worker starts. A test that needs another timezone SHALL supply it without changing the process timezone.

#### Scenario: Stryker dry run in a non-UTC host timezone

- **WHEN** `pnpm exec stryker run --mutate src/shared/format-timestamp.ts --dryRunOnly` runs with `TZ=America/New_York`
- **THEN** the initial test run passes and the command exits 0

#### Scenario: Full unit suite under the threads pool

- **WHEN** the full unit suite runs with `--pool=threads` in the non-UTC host timezone `America/New_York`
- **THEN** it passes with the same results as under `--pool=forks`, and no test file writes `process.env.TZ`
