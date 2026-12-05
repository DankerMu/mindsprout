# Proposal

## Why

D1 makes `src/app/server/ai-services.ts` the only production composition root for AI provider adapters, but the current dependency-cruiser rules do not enforce that invariant outside `application/`. Per-user provider resolution makes direct adapter construction in a route or shared module a billing, credential-handling and mock-override risk.

## What Changes

- Add an `ai-adapters-only-from-composition` dependency-cruiser rule for every `src/**` import of `src/contexts/ai/infrastructure/providers/**`.
- Allow only the production composition file, `src/app` composition-root tests, and the providers directory itself. Other tests remain covered.
- Mirror the invariant in `constraints.yaml`, the architecture discipline guide and the enforcement index.
- Prove both directions with temporary, uncommitted probes: a production route import and a non-composition test import fail with the named rule; the current graph passes after their removal.

## Capabilities

### Modified Capabilities

- `module-boundaries`: adds the AI provider adapter composition-import requirement and its positive and negative scenarios.

## Impact

- `.dependency-cruiser.cjs`
- `constraints.yaml` `module_boundaries`
- `docs/engineering/architecture-discipline.md`
- `docs/engineering/enforcement-index.md`
- `decisions/implemented/testing/0006-test-files-exempt-from-domain-is-pure.md`
- No production behavior, adapter implementation, API or dependency changes.

## Issue #370 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: absent (expanded: shared CI gate configuration and a credential/mock ownership invariant)
Blast radius: a false negative permits provider/key/mock bypass; a false positive blocks legitimate composition tests or every boundary check
Selected risk packs: Config / gate integrity; Module boundaries; Legacy compatibility / current imports; Documentation / enforcement parity
Evidence floor: pre-rule route-probe `pnpm boundaries` exits 0; raw PR output shows both production-route and non-composition-test probes failing with `ai-adapters-only-from-composition`, followed by post-removal GREEN; `pnpm change-scope <verified-base>` committed/staged/unstaged/untracked sections prove no probe or production edit remains; decision 0006/config/constraints/docs describe the same three exceptions; `pnpm test:guardrails`, `pnpm decisions:check`, docs and scoped static checks pass with the constraints/gate-integrity change disclosed in the PR.
