# Tasks

## Risk Packs

- Selected — Public API / CLI / script entry: `pnpm dev:bg` is the shared local verification entrypoint; tasks 1.1–2.2 cover its contract.
- Selected — Config / project setup: process quota defaulting interacts with `.env`; tasks 1.1 and 2.2 cover both seams.
- Not selected — File IO / path safety / overwrite: no path or overwrite behavior changes; existing PID-file guardrails must remain green under 2.1.
- Not selected — Schema / columns / units / field names: no schema or persisted field changes.
- Not selected — Auth / permissions / secrets: no credentials, session, or permission behavior changes.
- Selected — Concurrency / shared state / ordering: launcher restart, ownership, and cleanup invariants are preserved by the existing cases in 2.1.
- Selected — Resource limits / large input / discovery: the low daily limit and exact 429 behavior are exercised by 2.2 without changing quota accounting.
- Selected — Legacy compatibility / examples: explicit process values and the existing prefixed CI invocation remain valid under 1.1 and 2.2.
- Selected — Error handling / rollback / partial outputs: existing launcher rejection and cleanup cases run under 2.1; 2.2 always stops the real server.
- Not selected — Release / packaging / dependency compatibility: no dependency, package, release, or lockfile changes.
- Selected — Documentation / migration notes: task 2.3 audits all documented smoke commands and changes only any inconsistency found.

## 1. Launcher Contract

- [x] 1.1 Extend the stubbed launcher guardrails to record child `AI_DAILY_QUOTA`; verify unset and empty process values produce `1`, and explicit `7` remains `7`. Run the new cases against the unchanged launcher and record the expected red result before editing it.
- [x] 1.2 Default `AI_DAILY_QUOTA` in `scripts/dev-bg.sh` with unset/empty semantics and no override of nonempty values; rerun the new launcher cases and record green results.

## 2. Verification and Contract

- [x] 2.1 Run `pnpm test:guardrails`; verify every pre-existing mock, restart, foreign-server, PID-ownership, cleanup, and gate-integrity case remains green without weakening an assertion.
- [x] 2.2 With the repository's normal local environment, run the documented `pnpm dev:bg && pnpm smoke` sequence and then `pnpm dev:stop` even on failure; verify both hurl files pass and `smoke/api.hurl` retains its exact second-Generate 429 assertion.
- [x] 2.3 Audit `AGENTS.md`, `.claude/skills/pre-push-checks/SKILL.md`, `constraints.yaml`, and `.github/workflows/ci.yml`; verify their smoke commands resolve to the unchanged package scripts and remain mutually consistent, editing only a demonstrated inconsistency. Run `pnpm docs:check` if documentation changes.
