# Proposal

## Why

The documented local smoke sequence starts a server whose default daily quota is 200, but its Generate scenario requires a second request to return 429. The verification entrypoint must supply the low mock quota itself so unrelated route and provider changes can be validated without ad-hoc environment prefixes.

## What Changes

- Make `pnpm dev:bg` default `AI_DAILY_QUOTA` to 1 only when its process-environment value is unset or empty.
- Preserve an explicitly supplied process-environment quota and all existing mock-provider, restart, foreign-server, PID-ownership, and cleanup behavior.
- Keep quota logic, smoke assertions, e2e startup, package scripts, and already-consistent documentation commands unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ai-generate-api`: local smoke startup supplies its required low quota through the documented `pnpm dev:bg` entrypoint.

## Impact

`scripts/dev-bg.sh`, its guardrail cases in `scripts/test-guardrails.sh`, and the `ai-generate-api` smoke requirement. No runtime application code or dependencies change.

## Fixture Triage

Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (override: shared script entrypoint and verification configuration)
Blast radius: a bad environment default breaks every local API smoke run or disables the intended quota scenario
Selected risk packs: Public API / CLI / script entry; Config / project setup; Concurrency / shared state / ordering; Resource limits / large input / discovery; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: new launcher cases red before and green after the fix; real `pnpm dev:bg && pnpm smoke`; `pnpm test:guardrails`
