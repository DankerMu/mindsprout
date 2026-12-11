---
id: 0048
title: Platform AI requests share a fail-open daily quota
kind: feature
status: archived
date: 2026-12-06
---

# Platform AI requests share a fail-open daily quota

## Problem

Platform-source Generate and Grow calls spend the platform provider key, but there is no per-user bound on request volume. The quota must cover both modes without charging users for their own providers, must admit a request before any provider call, and must define behaviour when the ledger itself is unavailable.

## Decision

- **One per-user daily request budget covers Generate and Grow.** `AI_DAILY_QUOTA` is a positive integer and defaults to 200. The day is the Asia/Shanghai calendar date. Rows in `ai_usage` are keyed by `(user_id, day, mode)`, with `mode` equal to `generate` or `grow`, but the limit applies to their sum.
- **Only platform-source requests count.** This includes the platform mock. User-provider requests and the provider connection test never consult the ledger. Administrators have no exemption.
- **Consumption is atomic at admission.** After JSON, session, body-bound, schema and provider-resolution checks, and before the response stream or any provider call opens, one RLS transaction as the signed-in user takes a per-user advisory transaction lock, sums that day's calls across modes, and increments the current mode only when the sum is below the limit. Earlier errors are uncounted; an exhausted budget returns 429 `{ "error": "quota-exceeded" }` without calling a provider.
- **Ledger failure fails open.** If consumption throws, the request proceeds uncounted and logs `ai.quota.failed` at warn level without request bodies or user content. Availability takes precedence over enforcing the bound during the outage.
- **Admitted requests are not refunded.** Provider failures, refusals and caller aborts still consume the request. The normal internal retry is part of the same admitted request, not another counted call.

## Alternatives considered

- **One row per user and day with a count column per mode:** rejected because adding a later mode would require a schema migration; the mode column keeps the ledger extensible.
- **Read-then-write without a per-user lock:** rejected because concurrent requests in different modes could both consume the last available call.
- **Counting user-provider requests or tokens:** rejected for this milestone. User providers do not spend the platform key, and token accounting is deferred until per-token billing requires it.
- **Fail closed when the ledger is unavailable:** rejected by the owner in favour of serving the request uncounted and exposing the outage through structured logs.

## Consequences

- A ledger outage temporarily removes the platform spend bound. The warn event makes that interval observable; tightening this availability choice requires a new decision.
- The quota complements generation caps and the 120-second limit in [decision 0045](../../implemented/feature/0045-generation-time-limit-120s.md); it does not change their per-request behaviour.
- This supplies the daily-quota deployment prerequisite named by [decision 0044](../../implemented/architecture/0044-user-supplied-provider-settings.md). It does not change user-provider resolution, user-provider live acceptance or the independent response-byte bound.
- Users have no remaining-quota display or endpoint, and no paid tier is introduced. Those product questions remain open.
- [Decision 0053](../../implemented/feature/0053-remove-platform-ai-daily-quota.md) supersedes this record entirely: M5 removed the quota and made a provider-side spending cap the deployment precondition. This record is retired to `archived/`; 0053 folds in the choices that would bind a reintroduced in-app bound.
