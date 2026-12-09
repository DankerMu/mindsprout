# Proposal

## Why

PRD §8 M5 is "粘贴提炼、侧边栏对话改图", accepted as "三种模式齐全". After M4 the product has two of the three AI entries in PRD §4: one-shot Generate and node-level Grow. Text import (PRD story 3) and the chat mode (PRD story 4) are missing, and three documented questions block them: whether import is an AI mode (`CONTEXT.md` Open Terminology Questions), what the chat model sees of the map (TECH §10), and where chat history lives (TECH §9 lists it, TECH §3 has no table).

The owner's Stage 1 grill (2026-12-09, 30 owner-decided branches, 4 fact-checked) fixed the shape:

- One change covers import and chat.
- **The daily quota is removed, not extended.** The owner decided the platform needs no in-app quota. The `ai_usage` ledger, `AI_DAILY_QUOTA` and the 429 answer go away as this change's first task group. The deployment precondition becomes a spending cap set in the provider's console.
- **Import is a new AI mode.** The model reads the whole pasted text in one conversation and emits the tree over several turns. There is no input chunking and no fixed character limit. The source text is never stored.
- **Chat replies in words as well as editing the map.** This revises decision 0002's "the port yields TreeOps only". The chat model sees the whole map with every note, can add, retext, delete, move, annotate and recolour nodes, and each user message is one undo step applied directly.
- **Chat history is stored per map in the database, in full.** The model sees every turn until the conversation no longer fits its context; then older turns are replaced by a model-written summary.
- **Budgets follow the model's context length**, which is configured with the model (platform environment variable, user provider setting, default 500k tokens). Occupancy comes from provider-reported usage.
- **Import and chat have no total time limit.** They time out only after 120 seconds without provider data.

## What Changes

- **Daily quota (removed, BREAKING for the API contract).**
  - Migration `0004` drops `ai_usage`. The quota port, its Postgres store, `AI_DAILY_QUOTA` and the admission step are deleted.
  - `POST /api/ai/generate` and `POST /api/ai/grow` no longer answer 429 `quota-exceeded`. The editor drops the quota notice.
  - A new decision supersedes 0048 and rewrites the deployment precondition in TECH §8.
- **Provider port (modified `ai-provider`).**
  - The port yields events instead of bare ops: `op`, `text`, `usage` and `activity`. A task may carry several tools and prior messages.
  - New tasks: Import, Chat and Summary. Generate and Grow keep their behaviour.
  - A task chooses its time limit: 120 seconds total (Generate, Grow) or 120 seconds idle (Import, Chat, Summary).
  - The single retry applies only while nothing has been emitted, text included. A summary's text is collected on the server and never streamed, so partial text does not block the summary's retry.
  - The mock provider gains deterministic Import, Chat and Summary scripts.
- **Text import (new).**
  - The empty-canvas form gains a 粘贴文本 mode. The node context menu gains 导入文本…, which opens a dialog and imports under that node.
  - `POST /api/ai/import` takes the text, a scope (`map` or `node`), the target id, the map title and the forest of node texts.
  - Map scope: the model names the map; the title lands on the primary root, and the map is renamed if it is still 新导图.
  - Node scope: the model sees the whole-map outline with the target marked, and the result is appended after the target's existing children.
  - Result caps: depth 4, 10 children per parent, 200 nodes in total, counted from the target.
  - An import session follows the Generate session rules: one lock, one undo step, Stop keeps partial results.
- **Chat (new).**
  - The editor header gets a 对话 button that opens a docked right-hand panel. The canvas narrows; the note card stays where it is.
  - `POST /api/ai/chat` takes the map id, the message, the title, the forest with notes and colours, and the selected node ids.
  - The model sees the whole map as an outline in which every node has an alias, notes are shown in full and selected nodes are marked.
  - The model may add children, change text, notes and colours, delete nodes, and move or reorder nodes. It cannot touch collapse state or floating-root positions.
  - The reply text streams into the panel and is rendered as Markdown with no raw HTML and no images; a link shows as its text and URL and cannot be followed.
  - Each user message is one AI session and one undo step. A reply with no edits leaves no undo step.
  - A collapsed node that receives added or moved nodes is expanded inside that undo step.
  - Closing the panel does not stop a running chat. The header Stop control stays visible for the whole session.
- **Chat history (new).**
  - Migration `0005` adds `chat_turns` under forced RLS, deleted with its map.
  - The server stores a turn when the stream ends, if the turn produced any reply text or edit. A turn that failed with nothing is not stored.
  - `GET /api/maps/{id}/chat` returns the history; `DELETE /api/maps/{id}/chat` clears it. The panel offers 清空对话.
- **Context budget (new).**
  - Migration `0006` adds an optional context length to `user_providers`; the settings page gains the field. The platform reads `AI_CONTEXT_TOKENS`. Both default to 500 000.
  - Before a provider call the server checks that the request fits. Occupancy is a text estimate calibrated by the usage the provider last reported for that map.
  - A chat that does not fit is compacted by cause. When the conversation is what does not fit, the model summarises the stored turns (one retry). When the map is, the notes of unselected nodes are hidden first, and no summary is requested for a map that does not fit by itself. What still does not fit is refused with a fixed error.
  - An import that does not fit is refused with the same error.
- **Live acceptance (modified `ai-live-acceptance`).** `pnpm e2e:live` makes one generation, one 展开, one import and one chat turn. The user-provider live mode is unchanged.
- **Documentation.**
  - PRD 0.7: §4 (AI replies in chat; chat context), §5 and §9 (no quota), §8 unchanged.
  - TECH: §3 (tables), §5 (event port, Import, Chat, context budget), §8 (routes, no quota, new precondition), §9 (M5 row), §10 (resolved).
  - CONTEXT: the import term closes; the quota invariant goes, and the two deployment preconditions that name the quota name the provider-side spending cap instead; the `ai` row no longer says "emits TreeOps only"; chat history joins the map and account rows.
  - Glossary: **Import**, **Chat**, **ChatTurn**, **Context length**; **AiMode** gains its new values; the 折叠 entry drops its quota wording.
  - AGENTS, `constraints.yaml`: the live run size; the `ai` row no longer says "emits TreeOps only"; the span-name example; the quota mentions go.
  - `docs/engineering/architecture-discipline.md`: the `ai` row.
  - README Known Limitations.
  - New decision records: quota removal (supersedes 0048), Import mode, Chat mode and the event port (amends 0002 and 0047), context length and compaction with the idle limit (amends 0045), and the live run size (amends 0039 and 0049).

## Capabilities

### New Capabilities

- `text-import`: the editor's import entries, the import session, its undo step and notices.
- `ai-import-api`: `POST /api/ai/import`, covering its request contract, checks, streaming and published contract.
- `chat-panel`: the docked chat panel, sending and stopping, the chat session and undo step, reply rendering, history display, clearing and notices.
- `ai-chat-api`: `POST /api/ai/chat`, covering its request contract, checks, the stream with reply text, and when a turn is stored.
- `chat-history`: the stored turns and summaries, their isolation and lifetime, and the read and clear routes.
- `ai-context-budget`: the configured context length, how occupancy is measured, the fit rule, summary compaction, note hiding and the refusal.

### Modified Capabilities

- `ai-provider`: the event port; multi-tool tasks with prior messages; the Import, Chat and Summary tasks; the per-task time limit; the retry rule; usage reporting; the mock scripts; the `mode` values.
- `ai-daily-quota`: every requirement is removed.
- `ai-generate-api`: the 429 answer is removed.
- `ai-grow-api`: the 429 answer is removed.
- `topic-generation`: the quota notice is removed; the empty-canvas form shares its place with the import mode.
- `node-grow`: the quota notice is removed.
- `canvas-editing`: the context menu gains 导入文本….
- `provider-settings`: the optional context length field.
- `ai-live-acceptance`: the platform live run adds one import and one chat turn.

## Impact

- **Code:**
  - `db/migrations/0004`–`0006`
  - `src/contexts/account/{domain,application,infrastructure,acl}` (quota removal, chat history store, provider settings field)
  - `src/shared/env.ts`
  - `src/contexts/ai/{domain,application}` (event port, tasks, outline, assemblers, prompts, context budget)
  - `src/contexts/ai/infrastructure/providers/*` (events, tools, usage, activity, mock scripts)
  - `src/app/server/*` (admission without quota, event stream, chat orchestration)
  - `src/app/api/ai/{generate,grow,import,chat}/route.ts`, `src/app/api/maps/[id]/chat/route.ts`, `src/app/api/settings/provider/*`
  - `src/contexts/map/{domain,application,infrastructure}` (AI source events, import and chat sessions, chat history port, menu, notices)
  - `src/components/{editor,canvas}/*`, `src/app/settings/*`
- **APIs:** new `POST /api/ai/import`, `POST /api/ai/chat`, `GET` and `DELETE /api/maps/{id}/chat`; the 429 answers removed; a new optional field on the provider settings routes. All in `schemas/openapi.yaml`, with smoke entries.
- **Data:** one destructive migration (`ai_usage`, local databases only; nothing is deployed) and two additive ones.
- **Critical Paths:** `db/migrations/`, `src/contexts/account/`, `src/contexts/ai/infrastructure/providers/`, `src/app/api/`, `src/app/server/`, `constraints.yaml`, `AGENTS.md` and the e2e live configuration.
- **Dependencies:** one Markdown renderer for the chat panel.
