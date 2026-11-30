---
id: 0043
title: Relax the M3 live latency targets to 8 s and 15 s
kind: process
status: implemented
date: 2026-11-30
---

# Relax the M3 live latency targets to 8 s and 15 s

## Problem

[Decision 0039](0039-opt-in-local-live-ai-acceptance.md) makes `pnpm e2e:live` the only check of M3's latency acceptance: the first node within 6 s (PRD §6) and a three-layer map within 10 s (PRD §8).

The M3 close-out re-run on `main` at `f05854b` ([epic #295](https://github.com/DankerMu/mindsprout/issues/295#issuecomment-7269723984)) met those targets in only one of three runs:

| Run | Provider          | First node | Complete |
| --- | ----------------- | ---------- | -------- |
| 1   | Anthropic-native  | 4184 ms    | 10300 ms |
| 2   | OpenAI-compatible | 6600 ms    | 11726 ms |
| 3   | Anthropic-native  | 4639 ms    | 9777 ms  |

Functional behaviour held in every run. Since the passing #315 runs (7285 and 8092 ms), the only change on the generation path is catch-only logging (#364). Runs 1 and 3 ran the same code minutes apart and still differ by about 0.5 s. The variance is in the provider's response time.

## Decision

- **New targets:** the first node is visible in under **8 s**, and the three-layer generation completes in under **15 s**. Each is about 1.25 × the slowest close-out measurement, rounded up.
- `e2e/ai-live.spec.ts` (`FIRST_NODE_MS`, `COMPLETE_MS`), PRD 0.4 §6/§8 and spec `ai-live-acceptance` state the new values.
- The close-out runs count as passing M3 acceptance under these targets.
- The owner decided this on 2026-11-30 ("relax target，全部通过"). AGENTS.md requires a record before any threshold is lowered, and this is that record.

## Alternatives considered

- **Keep 6 s / 10 s and optimise:** for example, dropping the model's empty third turn or tightening the server-side stop. Not chosen now. The owner preferred to accept the current provider latency. Optimisation stays possible later, and the targets can be tightened again when it lands.
- **Keep 6 s / 10 s and re-run until green:** rejected. Selecting a passing sample hides real latency and spends paid generations.

## Consequences

- An M3 live run now fails only on gross regressions or provider outages. Normal variance from dmxapi no longer fails it.
- Any future tightening of these targets is a new decision with fresh live evidence.
