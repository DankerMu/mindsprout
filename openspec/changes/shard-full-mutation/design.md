# Design

## Context

The five hosted profiles in #922's PR explain why a single runner is no longer sufficient. Keep the 170-minute command and 180-minute worker budgets. Keep weekly, dispatch and configuration triggers including manifests and locks.

## Goals / Non-Goals

Complete the configured plan without changing per-test coverage, file eligibility, worker concurrency per job, mutant timeout parameters, reporter status meanings or thresholds. No product or other workflow edits.

## Decisions

- Balance 14 disjoint sets of complete source files by descending bytes with deterministic tie breaks. Use the canonical mutate rules. Check literal bracket paths. A full initial run on the same SHA supplies an independent instrumented count.
- Keep native per-partition validation, sampler cleanup, failure diagnostics and artifacts. Disable matrix fail-fast. Identify a mutant by its partition and native id, verify each source belongs to the partition and reconcile the full set and counts before global acceptance.
- Keep native JSON and HTML with each partition. Publish a compact global manifest with summed native status counts, no averaging percentages or rewriting results.
- Redirect repetitive worker summary output. Only the aggregate job publishes the bounded summary. Keep permissions read-only and pin all actions.

## Risks / Trade-offs

More concurrent jobs cost additional setup and runner time. Source size approximates work. Check exact-head hosted completion, and revisit the diagnosis on renewed timeout. The existing advisory policy remains.

## Evidence of selection

Compare the union of native dry-run test IDs across partitions with the independent full initial run on the same SHA. Reject a mismatch. Keep the Vitest related-file policy and per-test analysis. Stryker computes each deadline from the unchanged timeout factor and base plus the measured net test time and overhead for that invocation. Shorter initial runs can change the resulting milliseconds. Record the measured difference.
