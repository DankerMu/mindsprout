---
id: 0053
title: Remove the platform AI daily quota
kind: feature
status: implemented
date: 2026-12-09
---

# Remove the platform AI daily quota

## Problem

[Decision 0048](../../archived/feature/0048-platform-ai-daily-request-quota.md) bounds platform Generate and Grow requests per user per day. M5 adds Import and Chat, the largest requests the product sends, and counting requests bounds the cheap ones and not the expensive ones. Each new mode would also have to join the mode list in three places: `AiMode`, the `ConsumeAiQuota` port type and the `ai_usage` check constraint. In the M5 Stage 1 grill (2026-12-09) the owner decided that the platform needs no in-app quota.

## Decision

- **The quota is removed, not extended.** Migration `0004` drops `ai_usage`. The `ConsumeAiQuota` port, `PostgresAiQuotaStore`, their wiring, `AI_DAILY_QUOTA`, the admission step, the 429 `quota-exceeded` answer of `POST /api/ai/generate` and `POST /api/ai/grow`, the client error code and its notices are deleted. Admission runs 415, 401, 413, 400, then provider resolution.
- **No AI request is counted.** This holds for every mode and every provider source.
- **The deployment precondition is a provider-side spending cap.** Before the first public deployment, the platform provider key has a spending cap set in the provider's console. Every statement that names the daily quota as a deployment precondition names this cap instead, next to SSRF protection ([decision 0044](../architecture/0044-user-supplied-provider-settings.md)) and the user-response byte bound ([decision 0046](../bug-fix/0046-cap-user-provider-response-bytes.md)).
- **This record supersedes decision 0048 entirely.** 0048's design choices that would still bind a reintroduced in-app bound are folded into the Consequences below.

## Alternatives considered

- **Keep the ledger and leave the new modes uncounted:** rejected by the owner; it bounds the cheap requests and not the expensive ones.
- **Extend the ledger to Import and Chat:** rejected by the owner; the platform needs no in-app quota.
- **Remove the quota in a separate change:** rejected because the new routes share admission, and a second mode list would be migrated only to be deleted.
- **In-app spend control:** not built. The provider-side cap replaces it. Revive at the first-deployment review if that cap is not enough.

## Consequences

- Nothing in the app bounds platform spend. Registration is open and Import and Chat send the largest requests. The owner accepted this; the bound is the provider-side cap, which is a deployment precondition and not code.
- Per-request bounds are unchanged: generation caps, the 1 MiB request body, the time limits ([decision 0045](0045-generation-time-limit-120s.md) as amended by [decision 0056](../architecture/0056-context-length-compaction-and-idle-limit.md)) and the user-response byte bound (0046).
- Decisions 0044 and 0046 keep their text. Where they name the daily quota as a deployment prerequisite, this record's spending cap applies, and each links here. Where decisions 0045 and 0047 cite the quota as the spend or call-volume bound, the spending cap replaces it, and each links here.
- Decision 0048 is retired to `archived/` by the change that implements this record.
- Reintroducing an in-app bound needs a new decision. 0048's choices are its starting point: one row per user, day and mode rather than a count column per mode, so a new mode needs no schema change; a per-user lock, so concurrent requests cannot both take the last call; counting at admission, before any provider call, with no refund for failures, refusals or aborts and no administrator exemption; on a ledger outage, 0048's owner chose fail-open (availability first) and tightening that needs an explicit owner choice; counting only requests that spend the platform key; token accounting only when per-token billing needs it.
- Users have no remaining-quota display. Whether a paid tier is needed stays an open PRD question.
- Implemented in [M5 Epic #530](https://github.com/DankerMu/mindsprout/issues/530) by PRs [#592](https://github.com/DankerMu/mindsprout/pull/592) (the routes stop counting), [#609](https://github.com/DankerMu/mindsprout/pull/609) (the editor client), [#595](https://github.com/DankerMu/mindsprout/pull/595) (the ledger and migration `0004`) and [#631](https://github.com/DankerMu/mindsprout/pull/631) (`AI_DAILY_QUOTA` out of scripts and workflows). On 2026-12-11 the platform live run passed on main `945fe46`, after these PRs merged ([live evidence](https://github.com/DankerMu/mindsprout/issues/530#issuecomment-7622579855)).
- [Decision 0060](../architecture/0060-ssrf-protection-not-built.md) removes the SSRF prerequisite and retains the provider-side cap for metered platform keys. Revisit in-app spend controls when a metered key serves other users and its cap proves insufficient.
