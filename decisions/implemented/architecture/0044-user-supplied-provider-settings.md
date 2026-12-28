---
id: 0044
title: User-supplied provider settings
kind: architecture
status: implemented
date: 2026-12-03
---

# User-supplied provider settings

## Problem

The platform environment selects one provider, but an individual user cannot supply a protocol, base URL, key and model. Adding that configuration crosses account persistence, AI composition, secret handling, browser settings and live acceptance. A fallback to the platform provider would conceal a broken user configuration, and an unrestricted user URL becomes an SSRF risk once the service is deployed.

## Decision

- A signed-in user has at most one provider configuration: `anthropic` or `openai-compatible`, one base URL, one model and an optional key subject to the protocol rule. Only tool-calling models are supported.
- **Account owns settings; the composition root bridges to AI.** The account context owns validation, persistence, encryption and credential resolution. `src/app/server/` resolves a plain provider configuration for one request and passes it to the existing AI factory. The AI context does not import account or persist keys.
- **Keys are owner-bound authenticated ciphertext.** AES-256-GCM uses a fresh 12-byte IV, a 16-byte tag and the UTF-8 user id as additional authenticated data. The stored form is `aes-256-gcm$<iv>$<tag>$<ct>` with canonical padded standard base64 fields. The 32-byte encryption secret comes only from server environment. Plaintext exists only in server memory for one request; responses and logs never contain it. Secret rotation is not supported.
- **Resolution is mock, then user, then platform.** `AI_PROVIDER=mock` forces the mock without reading user settings. Otherwise a stored user configuration wins; without one, the platform provider applies; with neither, generation reports `ai-unavailable`. A user configuration that cannot be decrypted or whose encryption secret is unavailable reports `provider-settings-unavailable`. No user failure falls back to the platform provider.
- **A blank key preserves a stored key only for the same endpoint.** Both protocol and base URL must be unchanged. Changing either without supplying a key stores no key; applying this rule to `anthropic` without a key is invalid. The same rule governs connection tests, which do not save settings.
- **Any HTTP(S) base URL is accepted without trimming or normalization during the local-only stage.** SSRF protection for user base URLs and daily quota are hard prerequisites of the first deployment. A deployed hosted service must not claim to connect to Ollama on a user's computer.
- **Online Ollama is not supported.** `http://localhost:11434/v1` works only when MindSprout itself is self-hosted on that machine. The existing OpenAI-compatible adapter is reused, and its key may be empty.
- **Verification stays mock-only.** User settings never override the mock used by routine verification servers. A second owner-opted local exception, `pnpm e2e:live:user`, tests one user-provider connection probe and one generation with a DeepSeek OpenAI-compatible configuration. It has no CI path and no retry loop, and its timings are acceptance evidence. This amends [decision 0039](../process/0039-opt-in-local-live-ai-acceptance.md), whose platform live exception remains.
- **The JSON-mode channel and capability router are deferred.** This partially supersedes [decision 0002](0002-multi-provider-ai-layer.md) on those two points only. The JSON channel revives when a model a real user needs cannot call tools; the capability router revives only when that channel returns and providers need channel selection. The Provider port, transport adapters, TreeOp validation and real-key restrictions remain governed by 0002.

## Alternatives considered

- **Platform environment only:** rejected; it does not support per-user keys or self-hosted local models.
- **An AI-to-account ACL:** rejected; the composition root already sees both contexts, so another cross-context port adds indirection without improving isolation.
- **Postgres `pgcrypto`:** rejected; it would place the encryption secret in SQL statements and query logs.
- **Fallback from a failed user configuration to the platform provider:** rejected; it hides the failing configuration and sends generation somewhere the user did not choose.
- **Always retain a blank key, or never retain it:** rejected. Endpoint-independent retention can send a key to a host the user did not pair it with; never retaining makes model-only edits unnecessarily destructive.
- **A hosted proxy to a user's local Ollama:** rejected for this milestone; it expands SSRF exposure and cannot make an online service reach the user's loopback interface.
- **Run user-provider acceptance in CI or allow live retries:** rejected because they create paid-key and runaway-billing paths. The local mock rehearsal covers the flow without a real request.
- **Ship JSON mode and the capability router now:** rejected because M3.5 requires only tool calling. Their deferred revival triggers remain explicit rather than deleting the earlier rationale.

## Consequences

- Provider settings are local-only until SSRF protection and quota land. Those are deployment prerequisites, not optional follow-ups.
- A lost or changed encryption secret strands stored keys. Generation reports `provider-settings-unavailable`; the user re-enters the key or clears the configuration. Rotation requires a future decision.
- Routine tests, CI, smoke and default E2E remain mock-only. The two live commands are local owner-opted exceptions and provide evidence only for their respective paths.
- Decision 0039 is amended by the second live exception. Decision 0002 remains active except for the deferred JSON channel and capability router; both records cross-link this decision.
- Implemented on 2026-12-06: the user-provider live acceptance passed once against dmxapi's OpenAI-compatible endpoint with `deepseek-v4.1-flash-1017` (#400, evidence on #375), and the milestone documentation closed out in #401.
- [Decision 0053](../feature/0053-remove-platform-ai-daily-quota.md) removes the daily quota. The provider-side spending cap replaces the quota as the deployment prerequisite named here; SSRF protection is unchanged.
- [Decision 0060](0060-ssrf-protection-not-built.md) removes the SSRF prerequisite for user base URLs. The acceptance server must remain accessible only through the tunnel. The provider-side spending cap still applies to metered platform keys.
