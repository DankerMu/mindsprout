---
id: 0057
title: Platform live acceptance adds one import and one chat turn
kind: process
status: proposed
date: 2026-12-09
---

# Platform live acceptance adds one import and one chat turn

## Problem

[Decision 0039](../../implemented/process/0039-opt-in-local-live-ai-acceptance.md), as amended by [decision 0049](../../implemented/process/0049-platform-live-acceptance-adds-grow.md), limits `pnpm e2e:live` to one generation and one 展开. M5's acceptance is "三种模式齐全", and no mock run shows that a real provider follows the Import tools or the Chat tools and reply text.

## Decision

- **The platform live run is one test: one generation, one 展开, one import and one chat turn.** After the existing generation and 展开, the spec creates a second map, imports a short fixed text through the empty-canvas form, and sends one chat message that asks for one concrete edit. It asserts at least one imported node, reply text or at least one edit for the chat turn, and no notice. It prints the import and chat timings without thresholds.
- **The run protocol is unchanged.** A keyless rehearsal, `AI_PROVIDER=mock pnpm e2e:live`, proves the walk first. The owner runs `pnpm e2e:live` once per protocol, with no outer retry loop, and records the first-node, completion, 展开, import and chat timings in the Epic.
- **Every rule source that states the platform run size says one test + one generation + one 展开 + one import + one chat turn:** the four AGENTS places, the CONTEXT forbidden-logic row, `constraints.yaml`, and the live spec's header comment and guard message.
- **The user-provider live run is unchanged.** `pnpm e2e:live:user` stays one test + one connection probe + one generation, with the normal single pre-first-op retry only.

## Alternatives considered

- **Keep the platform run at one generation and one 展开:** rejected; M5's acceptance is "三种模式齐全", and the mock cannot show that a real provider follows the Import and Chat tools.
- **Add import or chat to the user-provider run:** rejected; that run is decision 0044's independently accepted contract, which this change does not govern.
- **Drive the live run into summary compaction:** not done; the live run stops after one chat turn, and only mock and scripted-provider evidence covers compaction ([decision 0056](../architecture/0056-context-length-compaction-and-idle-limit.md)).

## Consequences

- This record partially amends decisions 0039 and 0049 on the platform run size only. The CI refusal, mock defaults, no-retry rule, evidence rules and the user-provider run are unchanged.
- The first-node and completion targets of [decision 0043](../../implemented/process/0043-relax-m3-live-latency-targets.md) stay Generate's. The import and chat timings are functional evidence, not latency targets.
- Each paid run spends more: the import has several model turns over the pasted text, and the chat turn sends the whole map.
