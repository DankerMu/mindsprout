# Enforcement index — detail

Detail relocated from `AGENTS.md ## Enforcement Index`, which keeps the strictness profile and the `constraints.yaml` rule, and links here; `## Known blind spots (handed to review)` was relocated intact from it too. `## Native-surface local macOS evidence` has no root row; agents reach it through the binding CI protocol in [agent-operating-rules.md](agent-operating-rules.md#debugging-ci-failures) and the PR template's `## Runtime evidence` section.

## Rule table

| Rule / Convention                                       | Where it lives                                                             | Where it's checked                                                 | Level           |
| ------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------- |
| Lint (incl. naming regex, no-console, size, complexity) | `eslint.config.mjs`                                                        | `pnpm lint` + pre-commit (lint-staged) + CI layer1                 | block           |
| Formatter                                               | `.prettierrc.json`                                                         | `pnpm fmt:check` + pre-commit + CI layer1                          | block           |
| Type strictness                                         | `tsconfig.json`                                                            | `pnpm typecheck` + CI layer1                                       | block           |
| Module boundaries + cycles                              | `.dependency-cruiser.cjs`                                                  | `pnpm boundaries` + CI layer1                                      | block           |
| AI adapters only from composition                       | `.dependency-cruiser.cjs` (`ai-adapters-only-from-composition`)            | `pnpm boundaries` + CI layer1                                      | block           |
| Test coverage gate (90% per file)                       | `vitest.config.ts`                                                         | `pnpm test:unit` + CI layer2 `coverage-gate`                       | block           |
| API contract snapshot                                   | `schemas/openapi.yaml` + `schemas/snapshots/openapi.yaml.snapshot`         | `pnpm test:contract` + CI layer2                                   | block           |
| Integration tests (real DB, no self-skip)               | `vitest.integration.config.ts`                                             | `pnpm test:integration` + CI layer3                                | block           |
| API smoke                                               | `smoke/*.hurl`                                                             | `pnpm smoke` + CI layer3                                           | block           |
| E2E (zero console errors)                               | `playwright.config.ts` + `e2e/smoke.spec.ts`                               | `pnpm e2e` + CI layer7                                             | block           |
| Duplicate code (2%)                                     | `jscpd.json`                                                               | `pnpm duplicate-code` + CI layer4                                  | block           |
| Dead code                                               | `knip.json`                                                                | `pnpm dead-code` + CI layer4                                       | block           |
| Documentation gate                                      | `scripts/check-docs.mjs` + `docs/.docgate.json`                            | `pnpm docs:check` + CI layer4                                      | block           |
| Key API routes and UI paths                             | `constraints.yaml` → `scripts/check-key-routes.mjs`                        | `pnpm docs:check` + CI layer4                                      | block           |
| Decision-record gate                                    | `scripts/check-decisions.mjs` + `decisions/archived/MANIFEST.json`         | `pnpm decisions:check` + CI layer4                                 | block           |
| PR diff size (400 lines)                                | `constraints.yaml` (size_limits.max_pr_diff_lines)                         | CI layer6 (`.github/workflows/pr-diff-guard.yml`)                  | block           |
| Forbidden naming + scratchpad dirs + `src/` CSS Modules | `constraints.yaml` → `.git-hooks/check-naming.sh`                          | pre-commit hook + Claude Code write-time (`.claude/settings.json`) | block           |
| TDD pairing (new file ships its test)                   | `scripts/check-test-pairing.sh`                                            | pre-commit hook                                                    | block           |
| Secrets in commits                                      | `scripts/check-secrets.sh` (pre-commit) + gitleaks                         | pre-commit hook + CI layer5                                        | block           |
| SAST                                                    | semgrep `p/default` + `p/typescript`                                       | CI layer8                                                          | block           |
| Conventional commits                                    | `commitlint.config.cjs`                                                    | pre-commit hook (`commit-msg`)                                     | block           |
| Lockfile–manifest consistency                           | `.github/workflows/lockfile-guard.yml` + `scripts/check-lockfile-pairs.sh` | CI `Lockfile–manifest consistency` (separate label-aware workflow) | block           |
| Agent write-time deny list                              | `.claude/settings.json`                                                    | Claude Code sessions only (pre-commit + CI remain the floor)       | block           |
| Branch protection (required checks, strict up-to-date)  | GitHub classic `main`; all 3 checks pinned to GitHub Actions app `15368`   | server-side for non-administrators; merge procedure for the admin  | gate, non-admin |
| Guardrail self-test, AGENTS.md liveness                 | `scripts/test-guardrails.sh`, `.github/workflows/weekly.yml`               | `pnpm test:guardrails` + CI each PR + weekly                       | warn            |
| Mutation testing                                        | `stryker.config.mjs` + `scripts/mutation-shards.mjs` (0071)                | `pnpm mutation` + CI partitions weekly, dispatch and config PRs    | warn (advisory) |
| Function length (200 lines)                             | `constraints.yaml` (`size_limits.max_function_lines`)                      | reviewer agent                                                     | review-only     |
| Installed dependency licenses                           | `constraints.yaml` (`dependencies.allowed_licenses`)                       | `pnpm licenses:check` + anti-drift + CI layer4                     | block           |
| Critical-path cross-review protocol                     | `## Critical Paths` + `risk-adaptive-cross-review` skill                   | reviewer + verifier subagents                                      | review-only     |
| Rules for servers (deployment order, authorisation)     | `AGENTS.md`, `CONTEXT.md`, `constraints.yaml`, `agent-operating-rules.md`  | no machine check enforces the order or the standing authorisation  | review-only     |

## Known blind spots (handed to review)

- The route check recognises Hurl request lines, literal Playwright `goto` calls and the smoke walk's `routes` table. Reviewers check that tests exercise the intended behavior and that `pending` entries still need that status.
- Coverage gate: proves lines ran, not that assertions are meaningful — the reviewer agent checks test strength; Stryker reports survivors weekly.
- Docs gate: verifies file existence and section presence, not content accuracy. Contract snapshot: catches drift in `schemas/openapi.yaml` only — a route never registered there is invisible; `AGENTS.md ## Where new behavior goes` makes registration part of adding a route.
- Secret regex guard: catches known credential shapes only; gitleaks in CI is the broader net, and neither sees a secret pasted into a decision record's prose. A declared blind spot is a review obligation; an undeclared one is a hole nobody owns.

## Branch protection (applied)

- Where it lives: GitHub classic branch protection on `main` (rulesets unused).
- Inspect: `gh api repos/DankerMu/mindsprout/branches/main/protection`; confirm `required_status_checks.checks` contains exactly the three context/`app_id` pairs below, `required_status_checks.strict: true`, `required_linear_history.enabled: false`, and `enforce_admins.enabled: false`.
- Required checks: `All checks passed`, `Lockfile–manifest consistency`, `PR diff size guard` — all pinned to GitHub Actions (`app_id: 15368`; [decision 0013](../../decisions/implemented/process/0013-pin-required-checks-to-github-actions.md)).
- Level: gate for non-administrators (applied: strict up-to-date, three required checks, no force-push or deletion). Linear history is not required: PRs land as merge commits ([decision 0052](../../decisions/implemented/process/0052-drop-linear-history-requirement.md)).
- Administrator exemption: `enforce_admins: false`, and the account that performs every routine merge is an administrator, so the server does not stop that account. For it the required checks and the up-to-date rule are review-only: they hold through the merge procedure (the branch is up to date with `main` and all three checks pass on the PR head before `gh pr merge <PR#> --merge`), and merging as administrator to skip either is forbidden. With linear history not required, a merge that follows the procedure needs no exemption.

## Agent write-time deny list

- `.claude/settings.json` `permissions.deny` blocks force-push (`git push --force*`, `git push -f*`), `--no-verify`, and `.env` reads (`.env`, `.env.local`, `.env.development`, `.env.test`, `.env.production`).
- Checked in Claude Code sessions only; pre-commit + CI remain the floor.

## Native-surface local macOS evidence

- CI qualifies the installed native package and both browser modes on Linux x64 GNU only, as a dependency of `All checks passed`. [Decision 0038](../../decisions/implemented/testing/0038-delete-darwin-native-ci-leg.md) deleted the Darwin CI leg ([#286](https://github.com/DankerMu/mindsprout/issues/286)); no CI job is quarantined.
- A PR, including a Renovate update, that changes any of the following needs local macOS arm64 evidence before merge:
  - `scripts/native-*`
  - `.github/actions/native-installed-runtime/`
  - the native jobs in `.github/workflows/ci.yml`
  - `patches/native/`
  - the `@next/swc-*` overrides or their lockfile entries
- Evidence: its `## Runtime evidence` cites, for the PR head, a passed local macOS arm64 run of `pnpm native:browser restored-lifecycle` and `pnpm native:browser source-change` against the frozen installed tree, with head SHA, command, exit code and `result.json` status. Each run uses an owned Postgres 16 database prepared with `pnpm db:setup`, never a shared developer database.
- Without a macOS arm64 machine the PR is blocked, not exempt. A green `All checks passed` does not replace the evidence.
- Checked by the reviewer agent and by the merging agent before merge, using step 7 of the [CI protocol](agent-operating-rules.md#debugging-ci-failures). No machine check enforces it. Level: review-only.
