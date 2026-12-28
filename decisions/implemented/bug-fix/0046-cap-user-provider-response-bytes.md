---
id: 0046
title: Cap user-provider streaming response bytes
kind: bug-fix
status: implemented
date: 2026-12-06
---

# Cap user-provider streaming response bytes

## Problem

User-selected endpoints were bounded only for probes and non-2xx generation responses. A successful 2xx SSE response could stream an unterminated line or unlimited events into SDK buffering until the 120-second timeout or process memory exhaustion. Any signed-in user could point their configuration at such an endpoint and affect the shared server.

## Decision

- Apply one shared transport bound to every user-selected endpoint response before SDK consumption: **8 MiB for each 2xx generation response** and the existing **64 KiB for every non-2xx generation or connection-probe response**.
- Enforce the bound through both declared `Content-Length` and actual streamed bytes. Do not pre-buffer a successful body; below the limit, forward each chunk immediately so the first valid op does not wait for the complete response.
- On overflow, cancel the original response body and use the adapters' existing fixed provider failure. A user failure never falls back to the platform provider. Normal pre-first-op retry, caller cancellation and [decision 0045](../feature/0045-generation-time-limit-120s.md) timing remain unchanged.
- Platform-provider responses are unchanged. The user-response bound joins SSRF protection and daily quota as a first-deployment prerequisite alongside [decision 0044](../architecture/0044-user-supplied-provider-settings.md); it complements rather than supersedes either record.

## Alternatives considered

- **Keep successful streams unbounded:** rejected because a single user-controlled response can exhaust shared server memory.
- **Limit only an SSE line or event:** rejected because many valid small events still grow SDK/parser state and because parser construction belongs to the vendor SDKs. A total byte bound covers both shapes without modifying dependencies.
- **Read the complete response before parsing:** rejected because it delays the first op and still requires holding the whole accepted body in memory.
- **Use the existing 64 KiB cap for generation:** rejected because valid tool-calling SSE can exceed that size. The owner selected 8 MiB as headroom for normal maps while retaining a hard per-response bound.

## Consequences

- Successful user streams larger than 64 KiB and up to 8 MiB continue normally and remain incremental. A response over 8 MiB fails with fixed `provider-error`; its body is cancelled and no platform fallback occurs.
- The limit is per HTTP response. If the existing pre-first-op retry runs, each attempt has the same bound; the generation-wide 120-second timer and attempt rule are unchanged.
- The cap limits memory growth from untrusted endpoints but does not replace SSRF protection, daily quota or SDK output validation. Those controls remain independently required.
- [Decision 0053](../feature/0053-remove-platform-ai-daily-quota.md) removes the daily quota. The provider-side spending cap replaces the quota among the first-deployment prerequisites named here; this byte bound is unchanged.
- [Decision 0060](../architecture/0060-ssrf-protection-not-built.md) removes the SSRF prerequisite for user endpoints. The response byte limits remain in force.
