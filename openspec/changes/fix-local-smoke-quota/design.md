# Design

Change surface: `scripts/dev-bg.sh` and the launcher stub/cases in `scripts/test-guardrails.sh`; the existing `ai-generate-api` smoke requirement.
Must preserve: `AI_PROVIDER=mock`; explicit nonempty process `AI_DAILY_QUOTA`; restart and foreign-server refusal; PID ownership; cleanup; the 401/400/200/429 smoke sequence; the existing CI invocation.
Must add/change: export process `AI_DAILY_QUOTA=1` when that variable is unset or empty, before spawning `pnpm dev`; record the child-visible quota in launcher guardrails.
Governing invariant: the documented verification server always gives its mock child an explicit quota, defaulting to 1 without overwriting a caller's nonempty choice.
Sibling surfaces: `.github/workflows/ci.yml` smoke startup; `AGENTS.md` Verification Matrix; `.claude/skills/pre-push-checks/SKILL.md`; `constraints.yaml` verification entries; `smoke/api.hurl`; e2e server startup is excluded.
Seams under test: the stubbed `pnpm` child in `scripts/test-guardrails.sh`, then the real documented server-plus-hurl sequence.
Required evidence: unset process quota -> child sees 1; empty process quota -> child sees 1; explicit process quota 7 -> child sees 7; default local `.env` -> both smoke files pass, including exact second-Generate 429; existing launcher failure cases remain green.
Non-goals: quota accounting, provider behavior, smoke assertion changes, a new package script, e2e configuration, dependency or CI workflow changes.
Review focus: shell unset/empty semantics; process environment precedence over `.env`; no regression to process lifecycle guards; no weakened smoke or guardrail assertions; documentation commands remain consistent.

## Decisions

Use the existing `dev:bg` entrypoint rather than adding a second script or requiring every caller to add an environment prefix. The shell expression `${AI_DAILY_QUOTA:-1}` treats unset and empty identically and leaves every nonempty value untouched. Next.js gives process environment values precedence over `.env`, so the default also covers a local `.env` value of 200.

## Risks / Trade-offs

[An unconditional export would silently override an intentional caller quota] → Test explicit value preservation and keep the existing prefixed CI call valid.
[Launcher edits could regress cleanup or process ownership] → Reuse the existing guardrail harness and run the complete guardrail command after the focused red/green evidence.
