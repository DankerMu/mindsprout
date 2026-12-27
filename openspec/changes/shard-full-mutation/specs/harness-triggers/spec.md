## MODIFIED Requirements

### Requirement: Mutation discovery is separate and bounded

Mutation testing SHALL run weekly and remain manually invocable in its own workflow. Pull requests changing stryker.config.mjs, vitest.config.ts, package.json, pnpm-lock.yaml, .tool-versions, the mutation workflow or its partition and verification scripts SHALL trigger it. Unrelated PRs SHALL NOT trigger mutation solely because guardrail or liveness checks run. The job SHALL remain advisory and follow the bounded full-completion policy of mutation-testing.

#### Scenario: Mutation configuration alone changes

- **WHEN** a PR changes only stryker.config.mjs
- **THEN** the genuine mutation workflow runs for that PR

#### Scenario: Gate-only change does not require mutation

- **WHEN** a PR changes only jscpd.json
- **THEN** guardrail and liveness checks run independently without dispatching the mutation workflow for that PR
