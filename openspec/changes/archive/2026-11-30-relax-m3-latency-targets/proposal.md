# Proposal: relax-m3-latency-targets

Issue type: product decision (owner), applied to the live acceptance spec and docs
Fixture level: compact
Blast radius: the opt-in `pnpm e2e:live` thresholds and the PRD acceptance text. No product code changes, and no CI job changes, because CI never runs live (decision 0039).

## Why

M3 close-out acceptance (epic #295, comment of 2026-11-30) re-ran `pnpm e2e:live` on `main` at `f05854b`. Functional behaviour held in every run, but the latency targets were met in only one of three runs:

| Run | Provider          | First node | Complete |
| --- | ----------------- | ---------- | -------- |
| 1   | Anthropic-native  | 4184 ms    | 10300 ms |
| 2   | OpenAI-compatible | 6600 ms    | 11726 ms |
| 3   | Anthropic-native  | 4639 ms    | 9777 ms  |

The spread comes from the provider's response time, not from the code. The generation path is unchanged since the #315 runs (7285 and 8092 ms) apart from catch-only logging. On 2026-11-30 the owner decided to relax the targets and accept the M3 acceptance as passed.

## What Changes

- **New targets:** first node visible in under **8 s** (PRD §6, was 6 s), and the three-layer map completes in under **15 s** (PRD §8, was 10 s).
  - Both are about 1.25 × the slowest close-out measurement (6600 ms and 11726 ms), rounded up, so normal provider variance does not fail the run.
- `e2e/ai-live.spec.ts`: `FIRST_NODE_MS = 8000`, `COMPLETE_MS = 15_000`, and the header comment updated.
- `docs/PRD.md` moves to version 0.4. It records the change, §6, and the §8 M3 acceptance row.
- Spec `ai-live-acceptance`: the latency requirement and its scenario now state 8 s and 15 s.
- Decision 0039: its Context sentence names the new limits.
- New decision `0043` (process) records that the live latency thresholds were lowered, as AGENTS.md requires for any relaxed threshold.
- `README.md` roadmap: M1, M2 and M3 are ticked as delivered and accepted.

## Evidence

- The three close-out measurements above all pass under the new targets.
- `AI_PROVIDER=mock E2E_AI_LIVE=1 pnpm e2e:live` passes as a rehearsal of the edited spec. It uses no key.
- These all pass: `openspec validate relax-m3-latency-targets --strict --no-interactive`, `pnpm decisions:check`, `pnpm docs:check`, `pnpm lint`, `pnpm typecheck` and `pnpm fmt:check`.

## Impact

Docs, one opt-in e2e spec's constants, and decision records. There is no runtime, contract or CI change. Refs #295.
