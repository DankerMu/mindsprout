---
id: 0056
title: Context length drives compaction, and Import and Chat use an idle limit
kind: architecture
status: implemented
date: 2026-12-09
---

# Context length drives compaction, and Import and Chat use an idle limit

## Problem

Import sends a whole pasted text and Chat sends the whole map with its notes and every earlier turn, so a request can outgrow the model's context. The provider reports usage only after a call, and compatible endpoints signal overflow in incompatible ways. Both modes can also run longer than [decision 0045](../feature/0045-generation-time-limit-120s.md)'s 120-second total limit while the provider is still sending.

## Decision

- **The context length is configured with the model.** The platform and the mock read `AI_CONTEXT_TOKENS`; a user provider has an optional `contextTokens` setting from 1 000 to 10 000 000. Both default to 500 000.
- **Occupancy is a calibrated estimate.** `estimateTokens` counts non-ASCII code units × 1.5 plus ASCII code units ÷ 3, rounded up. The latest stored turn of the map with both `input_tokens` and `estimated_tokens` gives a ratio, clamped to 0.25–4, else 1. A request fits when its scaled estimate is at most 80% of the context length; the rest is left for output. The estimate covers the instruction, prior messages and user message, not the tool definitions.
- **Import is checked once with ratio 1.** A text that does not fit is refused with `context-too-large` before any provider call.
- **Chat compacts by cause.** With full notes and the prior messages, a fitting request is sent. If leaving out the prior messages makes it fit, the conversation is the cause: the stored turns are summarised and the request is rebuilt with the new summary. Otherwise the notes of unselected nodes are hidden, and the same test is repeated. A map that does not fit by itself with hidden notes is refused with `context-too-large` and no summary call. One request asks for at most one summary.
- **The summary is a `collect` task** with no tools, one turn and effort `low`, over the previous summary and the turns after it. A transport error or invalid output is retried once, with partial text dropped, so a summary costs at most two provider calls; a refusal or the idle limit ends it. Any failure sends `summary-failed`, stores nothing and leaves the map untouched. Success inserts a `summary` row.
- **The time limit is per task, with the existing 120-second constant.** `total` (Generate, Grow) is one timer from the start that covers the retry, as decision 0045 states. `idle` (Import, Chat, Summary) restarts on every event from the adapter, `activity` included. Both end with `timeout`.

## Alternatives considered

- **Estimate only:** rejected by the owner in favour of provider-reported usage.
- **React to the provider's overflow error:** rejected; compatible endpoints signal it in incompatible ways, and every adapter maps HTTP errors to one fixed error.
- **Drop the oldest turns:** rejected by the owner; a standing instruction given early would be forgotten silently.
- **Summarise whenever the request does not fit and turns exist:** rejected; a map that fits only with hidden notes would be summarised on every turn, and a map too large by itself would pay for a summary before being refused.
- **Retry the summary under the plain shared rule:** rejected; a summary that failed after its first delta would never be retried, although no client has seen its text.
- **A total time limit for Import and Chat:** rejected by the owner; they time out only after 120 seconds without provider data.
- **Restarting the idle timer on ops:** rejected; the OpenAI-compatible adapter yields nothing while it buffers a model turn, so only provider bytes show progress.
- **Depth trimming of the map outline, context checks for Generate and Grow, and a cheaper summary model:** not built. Revive when a small-context user works on a large map, when Grow fails on a large map, and when summary cost matters.

## Consequences

- **M7 proposal.** [0076](../../proposed/architecture/0076-bounded-material-synthesis.md) would add visual budgeting and bounded synthesis for editor material. Direct JSON Import keeps its overflow refusal and Chat keeps its compaction rules.
- This record amends decision 0045: its single generation-wide timer applies to `total` tasks only. PRD §6 "每个 AI 请求有超时" stays true.
- Import and Chat have no wall-clock bound while the provider keeps sending; `maxTurns` and the per-turn output bound limit the work.
- A context length set above the model's real limit gives provider errors instead of compaction; the settings field asks for the real limit.
- The estimate's constants are tuned for CJK and Latin text. Calibration corrects a map's chat after one turn; an uncalibrated Import in another script may be refused early or accepted late.
- A summary can lose or distort earlier instructions. The turns stay stored and visible, the panel marks where a summary took over, and clearing starts again.
- The platform live run does not reach compaction; mock and scripted-provider tests are its only evidence.
- Implemented in [M5 Epic #530](https://github.com/DankerMu/mindsprout/issues/530): the per-task limit in PR [#601](https://github.com/DankerMu/mindsprout/pull/601); the Summary task in [#605](https://github.com/DankerMu/mindsprout/pull/605) and [#626](https://github.com/DankerMu/mindsprout/pull/626); the budget functions in [#632](https://github.com/DankerMu/mindsprout/pull/632); the context length in [#633](https://github.com/DankerMu/mindsprout/pull/633), [#634](https://github.com/DankerMu/mindsprout/pull/634) (migration `0006`), [#635](https://github.com/DankerMu/mindsprout/pull/635) and [#636](https://github.com/DankerMu/mindsprout/pull/636); the import check in [#637](https://github.com/DankerMu/mindsprout/pull/637); chat compaction in [#641](https://github.com/DankerMu/mindsprout/pull/641); the client error codes in [#607](https://github.com/DankerMu/mindsprout/pull/607). The 2026-12-11 live run ([live evidence](https://github.com/DankerMu/mindsprout/issues/530#issuecomment-7622579855)) does not reach compaction, as stated above.
