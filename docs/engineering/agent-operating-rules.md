# Agent operating rules — full protocols

Relocated from `AGENTS.md ## Agent Operating Rules`, which keeps the hard rules and links here. These protocols are binding; `AGENTS.md` is the hot path, this file the procedure. `## Live AI acceptance` and `## Code review self-check` were relocated intact from the `AGENTS.md` sections they name, which link here.

## Live AI acceptance

The run sizes of the `AGENTS.md ## Development Workflow` daily commands row, verbatim: Live AI acceptance (owner key, local only; platform = one test + one generation + one 展开 + one import + one chat turn; user = one test + one connection probe + one generation, normal single pre-first-op retry only; decision 0039): `pnpm e2e:live` / `pnpm e2e:live:user`.

The evidence of the two `AGENTS.md ## Verification Matrix` rows, verbatim:

| Surface                       | Command              | Evidence required                                                                                                                                                        |
| ----------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Live AI acceptance (platform) | `pnpm e2e:live`      | Platform: one test + one generation + one 展开 + one import + one chat turn; platform records first-node + completion + 展开 + import + chat timings in PR or Epic       |
| Live AI acceptance (user)     | `pnpm e2e:live:user` | user = one test + one connection probe + one generation, normal single pre-first-op retry only; user records first-node + completion timings only in PR or Epic; no Grow |

## Code review self-check

- Can explain "why this approach" vs the nearest obvious alternative; matched existing patterns unless there is a stated reason to diverge; addressed the bug/feature at the correct layer, not by silencing a symptom.
- Ran the checks selected per `AGENTS.md ### Scoped verification` and they pass on this branch (full `pnpm check` only when the change is repo-wide or CI needs diagnosing).
- Added/updated tests first and verified they fail before the fix and pass after; shipped the decision record if the change is non-trivial; updated docs only where they materially help.
- No canonicality violations (`_v2` files, duplicated logic, dead exports, scratch dirs); no hidden dependencies (implicit global state, undocumented environment-only behavior).
- Diff focused (≤400 lines, no drive-by refactors); PR description states intent, approach, test plan, risk, and what was not tested.

## Debugging CI failures

1. Classify the failing layer: `layer1-fast-checks` (fmt/lint/typecheck/boundaries), `layer2-unit-tests` (coverage, contract), `layer3-integration-tests` (DB, smoke), `layer4-anti-drift` (duplicate/dead/docs/decisions), `layer5-secret-scan`, `layer6-diff-size-guard`, `layer7-e2e`, `layer8-sast`, `lockfile-consistency`.
2. Read the logs first; extract the _first_ actionable error and the exact command CI ran.
3. Reproduce locally with the same `pnpm` script from `AGENTS.md ## Development Workflow` — never "something close".
4. Fix the root cause, not the symptom (correct a flaky test; do not raise timeouts).
5. Re-run that layer locally, then the scoped checks (`.claude/skills/pre-push-checks/SKILL.md`), before pushing.
6. If the failure is environment parity (OS/version/service), record the mismatch in `AGENTS.md ## Important Development Notes`.
7. A native-surface PR, including a Renovate update, merges only after its `## Runtime evidence` cites passed local macOS arm64 runs of `pnpm native:browser restored-lifecycle` and `source-change` for its head ([enforcement index](enforcement-index.md#native-surface-local-macos-evidence) lists the paths and evidence fields). Without a macOS arm64 machine the PR is blocked, not exempt. A PR merges when its required checks pass (`gh pr checks <PR> --required`). Every job in `.github/workflows/ci.yml` gates `All checks passed`, so a failed `ci.yml` job is a CI failure handled by steps 1–6, and no job is quarantined. Outside `ci.yml`:
   - **`Linux x64 GNU native repair`** (`native-hmr.yml`) must also pass when a native-surface PR triggers it, because candidate qualification is required evidence for shared-probe changes.
   - **Advisory workflows** (`mutation.yml`, `weekly.yml`) are reported, not merge-blocking.

Hurl download-transport failures use the incident-scoped authorization, same-head recovery and evidence rules in [decision 0019](../../decisions/implemented/process/0019-incident-scoped-hurl-recovery.md). Recovery never substitutes local results for required CI or retries an application-test failure under a transport authorization.

## Environment tiers

| Tier    | Agents may                                                                                                                                                                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local   | Everything within the rules                                                                                                                                                                                                        |
| Staging | The acceptance server: deploy by the runbook and the `pnpm deploy:*` commands, under the owner's standing authorisation until `m6-intranet-release` is archived, then on the owner's order ([rules](../../AGENTS.md#servers))      |
| Prod    | Only the agent on site, on the owner's order in that session, one order per deployment, by the operator's document and the bundle's commands; an agent of the development machine has no access ([rules](../../AGENTS.md#servers)) |

## Concurrency model

- Parallel agents use separate git worktrees (`git-worktree-workflows` skill; the `worktree-guard` hook denies writes outside a declared worktree root when `.worktree-guard.json` is present). Never share a working tree.
- Feature branches `agent/<issue>-<slug>`; one task = one branch. Rebase onto `main` before opening or updating a PR — no merge commits from `main` into the feature branch.
- Lockfile conflicts: re-run `pnpm install` from the merged `package.json` and commit the result ([regenerate the lockfile](dependency-patches.md#regenerate-the-lockfile)); never hand-merge `pnpm-lock.yaml`.

## Generated artifacts

- A lockfile change accompanies a manifest change (CI `lockfile-consistency`; the `lockfile-refresh` label is the documented exception and needs a justification in the PR).
- Snapshot updates (`schemas/snapshots/`, Playwright traces, Stryker reports) are reviewed hunk by hunk; CI only compares, never writes.
- Generated code is changed only via its generator.

## Incident-to-constraint ratchet

- Any non-obvious lesson costing more than 30 minutes becomes a dated entry in `AGENTS.md ## Important Development Notes` immediately (cap 10, pruned at milestones).
- An escaped defect that is subtle, systemic and costly to rediscover gets a postmortem (`../postmortem/README.md`); every lesson lands as prose + policy + a named mechanical guard, or says `not applicable` with a reason.
- The third same-class incident becomes a lint rule or hook — write the check, not more prose.

## Secrets handling

- Never read, cat, or print `.env*` files; `.env.example` is the only secrets-adjacent file agents open. Claude Code denies `.env`, `.env.local`, `.env.development`, `.env.test`, `.env.production` by name (`.claude/settings.json`) so the example stays readable.
- Need a variable's existence confirmed? Check key names in `.env.example`, never values. Never paste secret values into PRs, commits, logs, or chat; reference secrets by variable name only.
- A server's secrets file (`secrets.env` in the deployment directory): an agent writes it only through the `secrets` command (`pnpm deploy:secrets` for the acceptance server, `./deploy secrets` on site) and may update a key under the rule of that server ([Servers](../../AGENTS.md#servers)). It never reads or prints the file or a secret value of it; `secrets list`, which prints key names, is not a read.
- An agent never puts a secret value into a command, never asks for one in the conversation, and never prints or expands a variable that holds one.
- A secret value reaches `secrets set` only by `--from-env <NAME>` on the development machine, which names a variable and no value (`pnpm deploy:secrets set OPENAI_API_KEY --from-env DMXAPI_KEY`); by `DEPLOY_SECRET_<KEY>`, exported before the agent's session; or at the command's prompt, which does not echo.
- A plain setting may be said in the conversation and written in a command, as the value argument of `secrets set`; a secret key never is. The secret keys are the five generated values and the two keys that end in `_API_KEY`; every other key is a plain setting (decision 0059).
- The owner's copy of production's `PROVIDER_KEY_ENCRYPTION_SECRET` outside the server is made by the owner, by hand; an agent never makes it.
