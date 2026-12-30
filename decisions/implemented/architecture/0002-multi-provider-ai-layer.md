---
id: 0002
title: Provider abstraction over Claude, OpenAI-compatible and local models
kind: architecture
status: implemented
date: 2026-11-05
---

# Provider abstraction over Claude, OpenAI-compatible and local models

Status: active

## Problem

The product must work with Claude, OpenAI-style APIs (OpenAI, DeepSeek, Qwen, Moonshot, …) and locally hosted open models (Ollama, vLLM, LM Studio), including user-supplied keys and base URLs. Coupling the canvas to one vendor SDK would make each new provider a rewrite.

## Decision

- The `ai` bounded context exposes one port: `Provider.streamOps(request) → AsyncIterable<TreeOp>`. The canvas never sees a vendor type.
- Claude connects through the official `@anthropic-ai/sdk` directly (tool use with `strict: true`, streaming, prompt caching, server-side `fallbacks: "default"`); every OpenAI-compatible endpoint, including local servers, goes through one `openai-compatible` adapter parameterised by base URL, key and model.
- M3.5 supports tool calling only. [Decision 0044](0044-user-supplied-provider-settings.md) partially supersedes the earlier JSON-mode fallback: that channel is deferred until a model a real user needs cannot call tools; Zod validation and the retry/error boundary still apply to tool output.
- The capability-router plan is deferred with the JSON channel and revives only when providers need to select between reintroduced output channels. User-supplied keys remain encrypted at rest and decrypted only server-side.

## Alternatives considered

- **Vercel AI SDK for every provider including Claude** — lost: it lags the Claude API on tool-use streaming and cache features the product depends on; kept only as the OpenAI-compatible adapter base.
- **One vendor only (Claude)** — lost: contradicts the product requirement for local open models and bring-your-own-key.
- **Per-vendor code paths in the canvas** — lost: N providers × 3 interaction modes of drift; the TreeOp port removes the multiplication.

## Consequences

- **M7 proposal.** [0075](../../proposed/architecture/0075-confirm-material-destination.md) would disable automatic fallback for confirmed material requests only.
- `src/contexts/ai/infrastructure/providers/` holds one adapter per transport; `application/` holds generation and prompt assembly. The router and capability-type work is deferred under [decision 0044](0044-user-supplied-provider-settings.md); `domain/` retains the `TreeOp` contract.
- Tests and CI never call paid keys: provider tests use recorded fixtures or a mock provider (`AGENTS.md ## Agent Operating Rules`). The owner-opted local exceptions are `pnpm e2e:live` (one test + one generation + one 展开 + one import + one chat turn) and `pnpm e2e:live:user` (one test + one connection probe + one generation, normal single pre-first-op retry only), per [decision 0039](../process/0039-opt-in-local-live-ai-acceptance.md), [decision 0049](../process/0049-platform-live-acceptance-adds-grow.md), [decision 0057](../process/0057-platform-live-acceptance-adds-import-and-chat.md) and [decision 0044](0044-user-supplied-provider-settings.md).
- [Decision 0055](0055-chat-mode-and-ai-event-port.md) replaces the port with `Provider.streamEvents(task, signal) → AsyncIterable<AiEvent>`; every op still arrives as one `op` event.
- See `docs/TECH.md` §5 for the full design.
