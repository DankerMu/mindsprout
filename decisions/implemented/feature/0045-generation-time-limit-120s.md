---
id: 0045
title: Raise the generation time limit to 120 s
kind: feature
status: implemented
date: 2026-12-03
---

# Raise the generation time limit to 120 s

## Problem

The 30 s default generation limit can abort slower local and self-hosted models before they finish. The limit needs to accommodate those models without creating provider-specific timeout behavior or weakening the existing generation bounds.

## Decision

- When `timeoutMs` is omitted, `generate()` uses `DEFAULT_TIMEOUT_MS = 120_000` for every platform and user provider.
- One timer starts when the generation starts and spans both attempts. A provider still running at 120 s is aborted and the generation reports `timeout`; a provider finishing within the limit completes normally.
- Explicit `timeoutMs`, caller cancellation, the prohibition on retrying a timeout, fixed diagnostics and logging retain their existing behavior. The node, turn, token and attempt caps are unchanged.

## Alternatives considered

- **Keep the 30 s default:** rejected because slower local models can legitimately need more time.
- **Use different defaults for different providers:** rejected because one shared limit is simpler; an explicit `timeoutMs` remains available for a caller that needs a different limit.

## Consequences

- Risk: platform calls held up to 120 s, bounded by the caps and M4 quota.
- The existing generation caps continue to bound work, and M4 quota remains the spend bound required before deployment.
- The default applies only when `timeoutMs` is omitted; it does not change caller cancellation or an explicit timeout.
- [Decision 0053](../../proposed/feature/0053-remove-platform-ai-daily-quota.md), proposed, removes the M4 quota named above as the spend bound; once it is implemented, a provider-side spending cap is the deployment precondition.
- [Decision 0056](../../proposed/architecture/0056-context-length-compaction-and-idle-limit.md), proposed, makes the limit per task: this single timer applies to `total` tasks (Generate, Grow), while Import, Chat and Summary use an `idle` timer with the same 120 s constant.
