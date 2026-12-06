---
id: 0049
title: Platform live acceptance adds one node expansion
kind: process
status: proposed
date: 2026-12-06
---

# Platform live acceptance adds one node expansion

## Problem

[Decision 0039](../../implemented/process/0039-opt-in-local-live-ai-acceptance.md) limits `pnpm e2e:live` to one generation, which proves the M3 path but never exercises node-level Grow against a real provider. M4 needs live evidence for the main Grow action without adding a CI billing path or changing the separate user-provider acceptance contract.

## Decision

- **When implemented, the platform live run is one test containing one generation followed by one 展开.** The existing generation and latency assertions remain. After generation completes, the spec opens the first first-level node's context menu, runs 展开, and asserts that the node gains at least one child and that no notice appears before the Grow session ends.
- **The expansion has its own wait budget.** It stays within the server's 120-second request limit and is separate from generation's 15-second completion assertion. The first-node and generation latency targets in [decision 0043](../../implemented/process/0043-relax-m3-live-latency-targets.md) do not change.
- **The run protocol remains local and owner-opted.** A keyless mock rehearsal precedes the paid acceptance. The owner then runs `pnpm e2e:live` once for `openai-compatible` and once for `anthropic`; each run contains exactly one generation and one 展开, with no outer retry loop. CI remains keyless and all routine verification remains mock-only.
- **The user-provider live run is unchanged.** [Decision 0044](../../implemented/architecture/0044-user-supplied-provider-settings.md) retains `pnpm e2e:live:user` as one test with one connection probe and one generation, with the normal single pre-first-op retry only. It does not gain a Grow call.

## Alternatives considered

- **Keep platform live acceptance at generation only:** rejected because mock coverage cannot demonstrate that a real provider follows the Grow tool and streaming path.
- **Exercise all four Grow actions in every live run:** rejected as unnecessary paid volume for the M4 acceptance gate. Real-model tuning for the other actions waits for feedback from real use.
- **Add Grow to user-provider live acceptance:** rejected because it would change decision 0044's independently accepted run size and add cost to a path this amendment does not govern.
- **Run the expanded acceptance in CI:** rejected because it would introduce the paid-key and billing path that decision 0039 excludes.

## Consequences

- This proposal partially amends [decision 0039](../../implemented/process/0039-opt-in-local-live-ai-acceptance.md) on the platform run size only. Until the live spec changes, 0039's implemented one-test, one-generation rule remains authoritative; the spec and every rule source adopt the additional 展开 together.
- The existing CI refusal, mock defaults, evidence requirements and prohibition on retry loops remain in force. Live results provide acceptance evidence, while correctness continues to come from mock and fixture tests.
- The generation latency evidence remains comparable because the new step starts only after generation completes. The expansion's own completion is functional evidence, not a new latency target.
