# Tasks

## 1. Adapter composition gate

- [x] 1.1 Add the rule and constraints entry; first prove the pre-rule route probe exits 0, then capture raw PR output of both production-route and non-composition-test probes failing with `ai-adapters-only-from-composition`; remove every probe and capture current `pnpm boundaries` GREEN, including both existing `src/app` test consumers and provider-internal imports.
- [x] 1.2 Synchronize `architecture-discipline.md`, the enforcement index and decision 0006; verify `pnpm docs:check`, `pnpm decisions:check`, `pnpm test:guardrails`, scoped ESLint/Prettier, `pnpm typecheck` and `git diff --check`; inspect all four `pnpm change-scope <verified-base>` inventory sections to prove no probe or production edit remains, and flag the constraints/gate-integrity change plus RED/GREEN output in the PR.
