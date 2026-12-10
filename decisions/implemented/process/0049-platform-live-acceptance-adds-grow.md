---
id: 0049
title: Platform live acceptance adds one node expansion
kind: process
status: implemented
date: 2026-12-06
---

# Platform live acceptance adds one node expansion

## Problem

[Decision 0039](0039-opt-in-local-live-ai-acceptance.md) limits `pnpm e2e:live` to one generation, which proves the M3 path but never exercises node-level Grow against a real provider. M4 needs live evidence for the main Grow action without adding a CI billing path or changing the separate user-provider acceptance contract.

## Decision

- **The platform live run is one test containing one generation followed by one 展开.** The existing generation and latency assertions remain. After generation completes, the spec makes the first first-level node actionable, opens its context menu, runs 展开, and asserts that the node gains at least one child and that no notice appears before the Grow session ends.
- **The expansion has its own wait budget.** It stays within the server's 120-second request limit and is separate from generation's 15-second completion assertion. The first-node and generation latency targets in [decision 0043](0043-relax-m3-live-latency-targets.md) do not change.
- **The run protocol remains local and owner-opted.** A keyless mock rehearsal precedes the paid acceptance. The owner runs `pnpm e2e:live` once for `openai-compatible` and once for `anthropic`; each run contains exactly one generation and one 展开, with no outer retry loop. CI remains keyless and all routine verification remains mock-only.
- **The user-provider live run is unchanged.** [Decision 0044](../architecture/0044-user-supplied-provider-settings.md) retains `pnpm e2e:live:user` as one test with one connection probe and one generation, with the normal single pre-first-op retry only. It does not gain a Grow call.

## Alternatives considered

- **Keep platform live acceptance at generation only:** rejected because mock coverage cannot demonstrate that a real provider follows the Grow tool and streaming path.
- **Exercise all four Grow actions in every live run:** rejected as unnecessary paid volume for the M4 acceptance gate. Real-model tuning for the other actions waits for feedback from real use.
- **Add Grow to user-provider live acceptance:** rejected because it would change decision 0044's independently accepted run size and add cost to a path this amendment does not govern.
- **Run the expanded acceptance in CI:** rejected because it would introduce the paid-key and billing path that decision 0039 excludes.

## Consequences

- This record partially amends [decision 0039](0039-opt-in-local-live-ai-acceptance.md) on the platform run size and the single Grow step's functional acceptance-evidence scope only. Every current rule source states one generation followed by one 展开; 0039 retains its original M3 decision text and the shared CI, mock, retry and user-provider boundaries.
- The existing CI refusal, mock defaults, evidence requirements and prohibition on retry loops remain in force. Live results provide acceptance evidence, while correctness continues to come from mock and fixture tests.
- On 2026-12-08 the owner acceptance passed once per protocol with no outer retry. OpenAI-compatible recorded `first-node 2214 ms`, `complete 7374 ms`, `expand 4462 ms`; Anthropic-native recorded `first-node 4257 ms`, `complete 9597 ms`, `expand 4813 ms`. The evidence and the initial dense-target harness failure are linked from [M4 Epic #451](https://github.com/DankerMu/mindsprout/issues/451); the permanent no-paid regression covers that pre-menu actionability failure.
- The generation latency evidence remains comparable because the new step starts only after generation completes. The expansion's own completion is functional evidence, not a new latency target.
- [Decision 0057](../../proposed/process/0057-platform-live-acceptance-adds-import-and-chat.md), proposed, amends the platform run size set here by adding one import and one chat turn after the 展开. The 展开 step and its budget are unchanged.
