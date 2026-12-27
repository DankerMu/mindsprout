---
id: 0071
title: Complete the full mutation plan in parallel
kind: testing
status: implemented
date: 2026-12-26
---

# Complete the full mutation plan in parallel

## Problem

The 3,440-result model in [0018](0018-bounded-full-mutation-completion.md) no longer fits the workload. In the [7 December run](https://github.com/DankerMu/mindsprout/actions/runs/47893598266), 7,119 dynamic results took 5,748 seconds and 529 static results took 1,372 seconds. The [15 December run](https://github.com/DankerMu/mindsprout/actions/runs/49432738419) reached 10,248 of 10,711 results. By [21 December](https://github.com/DankerMu/mindsprout/actions/runs/50822528526) the plan had grown only 2.2%, but the first 7,000 results selected 633,761 tests instead of 535,729. Their elapsed time rose from 5,206 to 9,005 seconds. A [second host](https://github.com/DankerMu/mindsprout/actions/runs/50793038706) took 8,005 seconds for those same selections. Both test workload and host variation matter. Event file times approximate phase spans. The actual step summaries also exceeded the 1 MiB limit.

## Decision

This partially supersedes 0018's single invocation, sizing and global report rules and [0014](../process/0014-separate-guardrail-and-mutation-triggers.md)'s six-path limit and job layout. Keep every existing trigger, including manifest and lock changes that can change the test runner or its dependencies. Add `scripts/mutation-*.mjs` to cover the partitioner, validators and their tests. Keep the advisory job name on the aggregate, read-only permissions and pinned actions.

Distribute the configured whole source files across 14 jobs, largest by byte size first, placing each in the lightest job. Retain 170 minutes per command within 180 minutes per job. Keep the per-job concurrency, related-test selection, per-test analysis, timeout settings and thresholds. Stryker measures net time and overhead within each invocation, so the derived milliseconds may differ. Record those inputs. Run an independent, unpartitioned initial pass on the same commit.

The [25 December profile](https://github.com/DankerMu/mindsprout/actions/runs/51913457039) produced 3,828 dynamic results in 9,964 seconds. Applying 2.60 seconds per dynamic result to 11,430 and twice the 7 December static rate (5.2 seconds) to 1,104 gives roughly 591 minutes serially. Replaying the 193-file plan in 14 partitions projects 49 minutes for the slowest by these rates, or 118 minutes using summed native net time divided by four workers before overhead. These are estimates. Require hosted confirmation and diagnose any future overrun.

## Alternatives considered

- Extending a single job would still require several hours, with little room for growth.
- Removing manifest triggers would discard evidence on dependency changes and leave scheduled runs incomplete.
- Skipping static mutants, reducing the tested scope or accepting a partial score would change what a completion means.

## Consequences

Each partition must pass the native checks and cleanup of 0018. Mutant identity includes the partition and native id. Keep reports and failure diagnostics per worker. Accept only one complete set from one commit, run and attempt with exactly the expected sources, test ID union and full instrumented count. Sum native statuses, preserving tool errors and avoiding averaged scores. Replace repetitive Vitest summaries with one bounded summary of the combined counts. Preserve local `pnpm mutation` behavior.

Concurrent runners add setup and artifact costs. A later attempt needs the whole matrix because results from separate attempts cannot be mixed. If distribution changes, remeasure the slowest worker before adjusting the budget.
