---
id: 0075
title: Confirm the material destination and scope before inference
kind: architecture
status: proposed
date: 2026-12-30
---

# Confirm the material destination and scope before inference

## Problem

A file can disclose more than its visible text. The selected endpoint, target or amount of model work can change between choosing the source and submitting it.

## Decision

M7 D3 adds multipart `POST /api/ai/material` for an editor paste or one file. Both phases authenticate and check the session binding before reading the body. Reject cross-site submissions. Plan converts and budgets locally without model calls. Check that run can carry the full plan echo within the control and body limits. Show the destination kind, origin, model, scope, source range, outline disclosure, visuals, segment count and maximum calls. Warn about extra time and cost for every segmented plan.

Run requires explicit consent. Reprocess the same source and verify a five-minute, process-bound authentication tag over session, source and ordered parts, target and outline, plan, full endpoint and effective provider configuration. A mismatch, expiry or restart requires fresh consent. Exclude original files, credentials, bindings and private material from logs. Send only the authorised content to the selected model.

For material requests, disable the Claude fallback in [0002](../../implemented/architecture/0002-multi-provider-ai-layer.md). Reject redirects, fallback attempts, unsupported images and missing visual evidence. Never probe, switch providers or silently drop images.

## Alternatives considered

Keeping the upload server-side would avoid a second conversion but introduce retained private state. A probe could spend the user's key before consent and cannot prove the model understands the actual pages.

## Consequences

- **Compatibility.** Preserve direct JSON `POST /api/ai/import` under [0054](../../implemented/architecture/0054-text-import-ai-mode.md), the existing provider precedence and the mock override. No new map write or stored job is needed.
- **Exit.** Verify both adapters and the authenticated route with fixtures. Cancellation, tampering, expiry and endpoint changes must cause zero inference calls before renewed consent.
- **Rollback.** Remove the editor entry before its route, abort pending runs and invalidate outstanding plans. Never resubmit a confirmed file or paste through another route automatically.
