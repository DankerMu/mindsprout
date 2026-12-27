# Complete the hosted mutation plan

## Why

The weekly job exhausted its deadline as the plan and its tests grew. Vitest also filled the step summary before the final result.

## What Changes

Partition the configured sources across bounded jobs. Publish acceptance only after their native reports cover the same commit and the total matches a full instrumentation pass. Write one short summary.

## Capabilities

### Modified Capabilities

- `mutation-testing` retains full coverage with partitioned execution.
- `harness-triggers` includes the partition checker.

## Impact

- Issue type: test (#922)
- Fixture level: expanded
- Upstream suggested level: absent. Critical workflow and verification policy.
- Blast radius: mutation PRs, weekly and manual runs
- Selected risk packs: CI entry, configuration, discovery, compatibility, concurrency, file safety, errors, reports and documentation
- Evidence floor: hosted diagnosis, guardrails, partition and acceptance tests, PR and main runs
