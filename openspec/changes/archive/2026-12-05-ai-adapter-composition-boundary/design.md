# Design

## Context

The current graph has exactly four adapter import surfaces: production `src/app/server/ai-services.ts`, its test, `src/app/api/ai/generate/route.test.ts`, and the providers directory itself. D1's "nothing else imports adapters" is therefore true today but only review-enforced. The `module-boundaries` capability and `constraints.yaml` own the machine-readable rule contract.

## Goals / Non-Goals

**Goals:**

- Reject every non-composition production import of an AI provider adapter with a dedicated, actionable rule name.
- Preserve the two existing composition-root test consumers and provider-internal imports/tests.
- Keep config, constraints and enforcement documentation semantically identical.

**Non-Goals:**

- No adapter, provider-resolution, route or test behavior changes.
- No global test exemption, new production composition file, dependency or other-context rule changes.
- No probe or compatibility whitelist for a future production module.

## Decisions

### D1. One source-path rule with narrow composition exceptions

Add `ai-adapters-only-from-composition` with `severity: error`, `from.path: ^src/` and `to.path: ^src/contexts/ai/infrastructure/providers/`. `from.pathNot` contains exactly:

- `^src/app/server/ai-services\.ts$` — the production composition root;
- `^src/app/.*\.test\.tsx?$` — tests under the existing `src/app` composition root, covering both current direct consumers without blessing route production code;
- `^src/contexts/ai/infrastructure/providers/` — adapter implementations and their own tests.

A global `*.test.ts` exemption is rejected because it would also exempt `components`, `shared` and non-composition context tests. A route-test-specific filename whitelist is rejected because it encodes today's file names rather than the existing `src/app` ownership boundary.

### D2. Mirror the same ownership boundary in prose, constraints and decision 0006

Add the exception and target to `constraints.yaml` `forbidden_import_patterns`, and the scoped composition-test allowance to `allowed_dependency_directions` without contradicting the domain-only test exemption. Document the production-only rule and composition-root test scope in `architecture-discipline.md`; add a dedicated `block` row to the enforcement index. Update decision 0006 with the separate `src/app`-only adapter-test exception; tests elsewhere remain covered. No threshold or existing rule changes.

### D3. Exercise the rule with real dependency-cruiser inputs

Use temporary source probes, never committed fixtures:

1. Before the rule, a temporary route import makes `pnpm boundaries` exit 0, demonstrating the missing gate rather than merely asserting a not-yet-existing rule is absent.
2. With the rule present, that route probe and a temporary `src/components` test probe both fail and name the new rule. Capture the raw output for the PR.
3. Remove every probe. The unchanged production composition file, both `src/app` test consumers and provider-internal imports make the full `pnpm boundaries` pass; capture this GREEN beside the RED output.
4. Run `pnpm change-scope <verified-base>` and inspect committed, staged, unstaged and untracked sections to prove no probe or production edit remains. The PR flags the `constraints.yaml` gate-integrity change and includes `pnpm test:guardrails` plus `pnpm decisions:check` evidence.

A source-text assertion or a synthetic unit test of the regex is insufficient; the real `pnpm boundaries` command is the seam.

## Risks / Trade-offs

- [The `src/app` test exception is wider than one test file] → Production `src/app/api/**` remains covered by the route probe; tests outside `src/app` are rejected by the components probe.
- [Path regex drift between config, constraints and decision 0006] → Review all three against the same exceptions and run docs/decisions/static gates in the same change.
- [Temporary probe left behind] → Verify removal and the four explicit change-scope inventory sections before commit.
