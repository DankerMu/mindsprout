# Tasks

## 1. Truthful rehearsal diagnostics and evidence

- [x] 1.1 Implement ordered fixed-label failure reporting and run-specific success-only publication, including mock-only `screenshot`, `post-save-screenshot`, `cleanup-only` and `extra-probe` selectors with their direct guardrail updates; run primary+cleanup, armed primary+screenshot, cleanup-only, genuine final-count mismatch, standalone screenshot and success-then-failure proofs with zero configuration-value artifacts.
- [x] 1.2 Re-run all existing preflights, fill/normal rehearsals, selector refusals, `pnpm test:guardrails`, `pnpm typecheck`, scoped ESLint/Prettier, `bash -n scripts/test-guardrails.sh` and `git diff --check`; verify no real provider ran, the reusable screenshot path is retired, no evidence file entered git and production files are unchanged.
