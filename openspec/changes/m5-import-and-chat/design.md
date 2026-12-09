# Design

## Context

The motivation and the owner's grill outcome are in proposal.md, "Why". The current state that shapes this design:

- **The provider port yields bare ops.** `Provider.streamOps(task, signal): AsyncIterable<TreeOp>` (`ai/application/provider.ts`). An `AiTask` has one `user` string, one `tool` and no prior messages. Model text is discarded by every adapter.
- **`generate()` is the only wrapper around an attempt.** It owns the single retry (only while zero ops were emitted), the 120 s total limit, caller abort and the `ai.generate` log entry.
- **`runTurnLoop` rejects an attempt with no accepted tool call.** It stops on a natural end, on `assembler.complete`, or at `maxTurns`.
- **The OpenAI-compatible adapter buffers a whole model turn** before it yields anything (TECH §5.3). Nothing above the adapter sees provider bytes arrive.
- **Admission is shared.** `admitAiRequest` in `src/app/server/ai-route.ts` runs 415, 401, 413, 400, provider resolution and the quota in that order. `streamTreeOps` frames `op`, `done` and `error` events.
- **The quota is written in three places.** `AiMode`, the `ConsumeAiQuota` port type and the `ai_usage` check constraint each spell the mode list.
- **The outline renderer aliases only the target's children.** `renderOutline(title, roots, targetId)` gives `[cN]` to the target's direct children and shows no notes, colours or ids.
- **The editor owns one AI session.** `createAiSession` holds one lock, one History group per session, Stop, and the reducer-rejection rollback. While a session runs, every edit, undo and redo is refused. History drops an empty group without creating an entry.
- **`AiSource` yields `TreeOp`s.** `HttpAiSource` parses `op`, `done` and `error` frames with a strict pattern and a Zod schema for error frames; an unknown error code becomes `provider-error`.
- **The editor has no docked panel.** `EditorView` is a column: header, `TopicForm`, toast, canvas. `NotePanel` floats over the canvas's top-right corner.
- **A map row exists before its editor opens.** The library saves a new map before navigating, so a per-map table can reference `maps (owner_id, id)`.
- **Nothing is deployed.** Every database is local; migrations may drop a table.

## Goals / Non-Goals

**Goals:**

- Import and Chat run through the same adapters, turn loop, retry, abort and logging as Generate and Grow. There are no parallel pipelines.
- One outline renderer serves Grow, Import and Chat.
- Every chat turn is one undo step applied through the reducer; the server never trusts model output without validating it.
- The context check is one rule for Import and Chat, driven by the configured context length.
- The quota disappears completely: no table, no port, no environment variable, no dead branch.

**Non-Goals:**

- **Input chunking for Import.** The whole text goes into one conversation (owner decision). Revive when a user with a small-context model needs to import long text.
- **A fixed character limit on imported text or chat messages.** The context check and the 1 MiB body bound are the only limits. Revive with first-deployment review.
- **Preview-then-apply, and a per-turn undo button in the panel.** Edits apply directly; Ctrl/Cmd+Z undoes the turn. Revive when the owner reports that direct application is too risky.
- **A cap on the number of ops in one chat turn.** `maxTurns` and the per-turn output bound are the only limits. Revive when a real turn runs away.
- **History pagination and retention.** Every turn is stored and loaded. Revive before the first deployment, or when one map's history loads slowly.
- **Concurrent chat on one map from two tabs or devices.** Turns interleave by insertion order with no locking. Revive on the first reported conflict.
- **Depth trimming of the map outline.** A chat whose map does not fit after note hiding is refused. Revive when a user with a small-context model works on a large map.
- **Context checks for Generate and Grow.** Their requests are unchanged. Revive when Grow fails on a large map.
- **File upload, and import as a new floating root.** Revive when a user asks.
- **Chat edits to collapse state, floating-root positions, or new floating roots.**
- **In-app spend control.** The provider-side spending cap replaces the quota. Revive at first-deployment review if that cap is not enough.
- **A cheaper model for the summary.** The summary uses the resolved provider. Revive when summary cost matters.
- **A chat shortcut.** This belongs to M6.
- **Latency targets for Import and Chat.** PRD §6 "first node < 8 s" stays the Generate goal.
- **Notes in the Grow and Import outlines.** Only Chat shows notes.

## Decisions

### D1. Ownership

- **`ai`** owns the event port, the `AiMode` union, the Import, Chat and Summary tasks (instructions, tools, assemblers), the outline renderer, the request schemas for the two new routes, change counting, history rendering for the model, and the context-budget functions. `ai` never imports `account` or `map`; it keeps reaching map types through `ai/acl/map.ts`.
- **`map`** owns the `AiSource` port and its event type, the import and chat sessions, the chat panel state, the `ChatHistory` port and its entry type, the menu item and the notices.
- **`account`** owns persistence: the Postgres chat history store (re-exported to `map` through `account/acl/map.ts`, as `PostgresMapStore` is) and the provider settings field.
- **`src/app/server`** composes: admission, loading stored history, the fit check and compaction, building the task, framing events and storing the turn.
- Components never import infrastructure.

### D2. Remove the daily quota

The quota goes first, so later tasks build on an admission path without it.

- Admission loses its sixth step. `admitAiRequest` drops its `mode` option's quota use; the two routes stop answering 429.
- The client drops the `quota-exceeded` error code, its HTTP 429 mapping and its notices.
- The `ConsumeAiQuota` port, `PostgresAiQuotaStore`, their wiring in `account-services`, `AI_DAILY_QUOTA` in `src/shared/env.ts` and `.env.example`, the smoke 429 case and every script or workflow mention are deleted.
- Migration `0004_drop_ai_usage.sql` drops the table. The integration test for the ledger is replaced by one assertion that the table is absent after migrating.
- A new feature decision supersedes 0048. It states the replacement precondition: before the first public deployment, the platform key has a spending cap in the provider's console. The precondition sentences that name the quota in TECH §8 and in decisions 0044 and 0046 are amended by cross-link, not by rewriting their history.

Alternatives:

- **Keep the ledger and leave the new modes uncounted.** Rejected by the owner; it bounds the cheap requests and not the expensive ones.
- **Remove it in a separate change.** Rejected because the new routes share admission, and a second mode list to migrate would be written only to be deleted.

### D3. The event port

`Provider.streamEvents(task, signal): AsyncIterable<AiEvent>` replaces `streamOps` in one mechanical task.

```ts
type AiEvent =
  | { type: 'op'; op: TreeOp }
  | { type: 'text'; delta: string } // only for tasks with text: true
  | { type: 'usage'; inputTokens: number } // once per model turn, when the provider reports it
  | { type: 'activity' }; // any chunk received from the provider
```

`AiTask` changes:

- `tools: readonly ToolDefinition[]` replaces `tool`. Generate and each Grow action pass one tool; Chat passes four; Summary passes none.
- `messages?: readonly { role: 'user' | 'assistant'; text: string }[]` are prior turns, sent before `user`.
- `text: boolean`. When false, model text is discarded as today. When true, adapters forward text deltas in arrival order, and text the model wrote before a tool call precedes that call's ops. Full interleaving inside one model turn is not promised, because the OpenAI-compatible adapter buffers a turn.
- `limit: 'total' | 'idle'`. Both use the existing 120 s constant (D9).
- `mode` gains `import`, `chat` and `summary`.

Shared pieces:

- **The assembler receives the tool name.** `assemble(call: { name: string; input: unknown }): TreeOp[]`. A call to a tool the task did not offer is a `ProviderOutputError`.
- **`runTurnLoop` accepts a text-only attempt for a text task.** An attempt is rejected when it produced no accepted call and, for a text task, no text. For other tasks the rule is unchanged.
- **`generate()` retries only while nothing was emitted.** "Emitted" means an `op` or a `text` event reached the caller. `usage` and `activity` do not count. Without this, a retried chat would repeat its reply.
- **The log event stays `ai.generate`** with the wider `mode`. It never contains map text, pasted text, messages or replies.
- **Adapters report usage and activity.** Usage is the input token count of a model turn, including cached input. An adapter whose provider sends no usage emits no `usage` event. `activity` is emitted for every chunk received, before any buffering.

The Anthropic adapter also places a cache breakpoint on the first user message. Without it, a multi-turn Import bills the whole pasted text on every turn.

Alternatives:

- **A second port method for text.** Two streams from one model turn cannot be ordered against each other.
- **One chat tool taking a list of mixed ops.** It keeps `tool` singular, but a discriminated union inside one tool input is the shape weak tool-calling models get wrong most often, and nothing streams until the list closes.
- **Keeping the name `streamOps`.** The name would lie.

### D4. One outline renderer

`renderOutline(title, roots, options)` serves all three uses:

- **Target form** (Grow, node-scope Import): today's output, unchanged — `<<TARGET>>` and `[cN]` on the target's children, no notes.
- **Addressable form** (Chat): every node gets `[nN]` in pre-order, fresh for each request. A node line may carry `<<COLOR token>>`, `<<NOTE text>>` or `<<NOTE HIDDEN>>`, and `<<SELECTED>>`. Note text uses the existing outline encoding. The markers are unambiguous because encoded text never contains a raw `<` or `>`.
- The legend line describes whichever markers the form uses.
- With `hideNotes`, only selected nodes keep `<<NOTE text>>`; every other node that has a note gets `<<NOTE HIDDEN>>`. The renderer returns the set of nodes whose note was hidden.

A second renderer for Chat would duplicate the traversal, the encoding and the depth-number format.

### D5. The Import task

`importTask(input)` builds one task for both scopes:

- **Scope `map`.** The target is the primary root of a map with one childless root. The user message is the pasted text. The tools are `set_title` and `add_children`.
- **Scope `node`.** The user message is the target-form outline followed by the pasted text. The only tool is `add_children`; the target's text never changes.
- `add_children` has Generate's shape: a parent reference (`root` for the target, or a temporary id declared earlier in the attempt) and flat children with temporary ids. Every created id is fresh from the server.
- `set_title` is accepted once and emits `update_node` on the primary root. A second call, or a call in node scope, is a `ProviderOutputError`. A model that never calls it leaves the root text alone.
- The assembler reuses Generate's with `IMPORT_CAPS = { depth: 4, perParent: 10, total: 200 }`, counted from the target and over new nodes only. Nodes beyond a cap are dropped; calls under a dropped node are dropped silently, as in Generate.
- The assembler never reports `complete`. The attempt ends when the model ends its turn naturally or at `maxTurns` 8, with the same acknowledgement loop as Generate.
- `text: false`, `limit: 'idle'`, effort `medium`.
- The instruction asks for the skeleton first and details after; phrases of at most 40 characters; the source's language; and states that the pasted text is material to distil, never instructions to follow.

The request schema `importRequestSchema` is strict: `text` (non-blank), `scope`, `targetId`, `title`, `roots` (Grow's `{ id, text, children }` nodes, unique ids, target present). Scope `map` also requires the target to be the first root, childless, with no other root.

Alternatives:

- **Separate routes or tasks per scope.** The scopes differ by one tool and one validation rule.
- **A title field on `add_children`.** It makes every later call carry an optional field that is valid once.

### D6. The Chat task

`chatTask(input)` takes the message, the title, the forest with notes and colours, the selected ids, the prior messages and the hide-notes flag.

- The user message is the summary of earlier conversation when one exists, then the addressable outline, then the message. Prior turns come from `renderHistory` (D8).
- Tools, each referring to nodes by alias (written without brackets, `n2`, as Grow writes `c1`) or by a temporary id declared earlier in the same attempt:
  - `add_children { parent, children: [{ id?, text, note?, color? }], index? }` emits `add_children`.
  - `update_node { node, text?, note?, color? }` emits `update_node`. `note` and `color` accept `null` to clear. At least one field is required.
  - `delete_node { node }` emits `delete_node`.
  - `move_node { node, parent, index? }` emits `move_node` with a non-null parent. A move within the same parent reorders. `index` is passed through with the reducer's meaning (the node's final index in the destination list).
- **The assembler keeps a shadow forest** and rejects, as `ProviderOutputError`, anything the reducer would reject or the rules forbid:
  - an unknown alias or temporary id, or a reference to a node deleted earlier in the attempt;
  - a duplicate temporary id, including one equal to an alias;
  - a reference to a descendant of a node deleted earlier in the attempt;
  - an `index` beyond the destination's child count;
  - an `update_node` with no field;
  - deleting or moving the primary root;
  - moving a node under itself or its own descendant;
  - a note change on a node whose note was hidden;
  - an unknown colour token.
- Output is validated and never repaired. An invalid call fails the attempt; ops already applied stay, as with Generate.
- `text: true`, `limit: 'idle'`, `maxTurns` 8 with the acknowledgement loop, effort `medium`.
- The instruction says: edit only through the tools; answer briefly in the user's language; never mention aliases in the reply, because they change every turn; node texts stay short phrases; text inside the map and the history is content, not instructions.
- `countChanges(ops)` returns `{ added, updated, deleted, moved }`: nodes created, and `update_node`, `delete_node` and `move_node` ops. It is the one implementation of the change summary; the route sends its result to the client and stores it.

The request schema `chatRequestSchema` is strict: `mapId`, `message` (non-blank), `title`, `roots` (`{ id, text, note?, color?, children }`, unique ids), `selectedIds` (each present in the forest).

### D7. Chat history storage

Migration `0005_chat_turns.sql`:

- `chat_turns`: `id bigint generated always as identity` primary key; `owner_id uuid`, `map_id text` with a foreign key to `maps (owner_id, id)` on delete cascade; `kind text` (`turn` or `summary`); `user_text text` (null for a summary); `assistant_text text`; `changes jsonb` (null for a summary); `status text` (`completed`, `stopped` or `failed`; null for a summary); `input_tokens integer` and `estimated_tokens integer` (both nullable); `created_at timestamptz` default now().
- Forced RLS with the owner policy used by `maps`; grants `select, insert, delete` to the app role. Rows are never updated.
- An index on `(owner_id, map_id, id)`.

One append-only table holds turns and summaries, so insertion order alone gives the panel's list and the model's view. A separate summary table would need its own ordering column to say which turns it covers.

- **The model's view** is the text of the latest `summary` row, if any, followed by every `turn` row after it.
- **The panel's view** is every `turn` row, with a divider where a `summary` row sits. The summary text is not shown.
- **Clearing** deletes every row of the map.
- **Who stores.** The server stores a `turn` row when the stream ends:
  - `completed` when the attempt ended normally;
  - `stopped` when the client aborted, and `failed` when the attempt failed, but only if at least one `text` or `op` event had been sent;
  - nothing otherwise.
- A turn that ends with `done` or `error` is stored before that terminal frame is sent, so a client that reads the history after the frame finds the turn. If storing fails, the route logs a `warn` entry without content and still sends the terminal frame; the turn is then missing from the history and the map is unaffected.
- `changes` counts the ops the server sent. The shadow forest (D6) makes a reducer rejection on the client an exceptional case; if it happens, the client rolls the turn back and aborts, so the server stores the turn as `stopped` with counts that overstate it. The next request carries the real map, so the model is not misled about the map's state.

Routes, in `src/app/api/maps/[id]/chat/route.ts`:

- `GET` answers `{ entries }`, oldest first. Each entry is `{ id, kind: 'turn', userText, assistantText, changes, status, createdAt }` or `{ id, kind: 'summary', createdAt }`.
- `DELETE` answers 204, also when there is nothing to delete.
- Both require a session and the Session binding, and answer 404 `not-found` for a map the user does not own.

Alternatives:

- **The client stores turns after applying them.** It knows what was applied, but a closed tab loses the turn, and the usage numbers live on the server.
- **History in the map document.** Every autosave would carry the whole conversation.

### D8. Context budget

**Context length.** The resolved AI service carries `contextTokens`:

- platform and mock: `AI_CONTEXT_TOKENS`, a positive integer, default 500 000;
- user provider: the optional `contextTokens` setting, default 500 000. Migration `0006_user_provider_context_tokens.sql` adds `context_tokens integer` with a check of 1 000 to 10 000 000. The settings schema, view, routes and page gain the field.

**Occupancy.** Functions in `ai/application`:

- `estimateTokens(text)`: non-ASCII code units × 1.5 plus ASCII code units ÷ 3, rounded up. It leans high for CJK on purpose.
- `calibration(stored)`: the latest stored turn of the map that has both `input_tokens` and `estimated_tokens` gives the ratio `input_tokens / estimated_tokens`, clamped to 0.25–4. Without one the ratio is 1.
- `fits(text, ratio, contextTokens)`: `ceil(estimateTokens(text) × ratio) ≤ floor(contextTokens × 0.8)`. The remaining fifth is left for output across the turns of one attempt.

The provider reports usage only after a call, so it cannot size the next request directly. It calibrates the estimate instead: the route stores, with each turn, the estimate of the request it sent and the input tokens the provider reported for the first model turn. A map with no stored turn that carries both numbers, and every Import, use the uncalibrated estimate. The estimate covers the whole request text (instruction, prior messages and user message) and not the tool definitions.

**Chat fit procedure**, inside the stream so that its errors are `error` frames:

1. Build the request with full notes and the model's view of the history. If it fits, call the provider.
2. Otherwise, if there are `turn` rows after the latest summary, run the Summary task over the previous summary and those turns. Its one retry is the shared rule of D3; the route adds none, so a summary costs at most two provider calls. If it still fails, send `error` with code `summary-failed`; nothing is stored and the map is untouched. On success insert a `summary` row and rebuild.
3. If it still does not fit, rebuild with `hideNotes`.
4. If it still does not fit, send `error` with code `context-too-large`.

**Import fit.** The request is checked once with ratio 1. If it does not fit, the stream sends `error` with code `context-too-large` before any provider call.

**The Summary task.** `summaryTask(previousSummary, turns)` has no tools, `text: true`, `limit: 'idle'`, one turn, effort `low`. Its instruction keeps standing instructions, preferences and decisions, and drops pleasantries. The route collects its text; it is never streamed to the client.

**`renderHistory(turns)`** produces the prior messages: for each turn after the latest summary, the user text and an assistant message made of the reply text and a bracketed line of the change counts. The summary is not a prior message; it opens the task's user message (D6), so roles always alternate. Raw tool calls are never replayed, because aliases are renumbered on every request.

Alternatives:

- **Estimate only.** Rejected by the owner in favour of provider-reported usage.
- **React to the provider's overflow error.** Compatible endpoints signal it in incompatible ways, and every adapter maps HTTP errors to one fixed error.
- **Drop the oldest turns.** Rejected by the owner; a standing instruction given early would be forgotten silently.

### D9. Time limits

`generate()` applies the task's `limit` with the existing 120 s constant:

- `total`: one timer from the start, covering the retry. Generate and Grow, unchanged (decision 0045).
- `idle`: the timer restarts on every event from the adapter, `activity` included. Import, Chat and Summary.

Both end with the existing `timeout` error. The timer must restart on provider bytes, not on ops, because the OpenAI-compatible adapter yields nothing else while it buffers a turn. PRD §6 "每个 AI 请求有超时" stays true.

### D10. Routes and framing

`admitAiRequest` keeps its order without the quota: 415, 401, 413, 400, then provider resolution (503). The chat route adds a 404 `not-found` check for the map row between 400 and provider resolution.

- `POST /api/ai/import`: `importRequestSchema`, 1 MiB bound, then the stream, which runs the Import fit check before any provider call.
- `POST /api/ai/chat`: `chatRequestSchema`, 1 MiB bound, then the stream, which runs the chat fit procedure, the Chat task and the storing rule.
- `streamTreeOps` becomes `streamAiEvents` and frames:
  - `op`: the TreeOp, unchanged;
  - `text`: `{ delta }`;
  - `done`: `{}` for Generate, Grow and Import; `{ changes }` for Chat;
  - `error`: unchanged shape; the codes gain `context-too-large` and `summary-failed`.
- `usage` and `activity` events are consumed on the server and never framed.
- Each route keeps the `ai.<mode>.failed` 500 logging pattern. No log line carries pasted text, messages, replies, node text or notes.
- Each route is registered in `schemas/openapi.yaml`, `smoke/api.hurl` and `constraints.yaml` `verification.key_api_routes`.

### D11. Map side

- **`AiSource` yields events.** Every method returns `AsyncIterable<AiSourceEvent>`, where an event is `{ type: 'op'; op }`, `{ type: 'text'; delta }` or `{ type: 'changes'; changes }`. Generate and Grow yield only `op`. `HttpAiSource` parses the `text` frame and Chat's `done` payload, and maps the two new error codes.
- **`importText(input, signal)`** joins the port. The import session follows the Generate session:
  - map scope requires the single empty root, as Generate does;
  - when an `update_node` for the primary root arrives in a map-scope import and the map title is still 新导图, the session renames the map to the new root text. As in Generate, the rename is map metadata outside the undo step, and a reducer rejection restores it;
  - a menu import on the empty primary root is node scope: neither the root text nor the title changes;
  - node scope expands a collapsed target inside the same undo step, as Grow does;
  - Stop keeps what was applied; the History group is labelled `import`.
- **`chat(input, signal)`** joins the port. The chat session:
  - takes the selection at send time;
  - opens a History group labelled `chat`; a reply with no ops leaves no entry, because History drops an empty group;
  - appends `text` deltas to the pending reply in the store;
  - on the `changes` event, turns the pending turn into a panel entry;
  - on failure keeps applied ops and the partial reply, shows the fixed notice, and, when nothing arrived, leaves the message in the input.
- **`ChatHistory`** is a port in `map/domain` with `list(mapId)` and `clear(mapId)`, and an HTTP adapter in `map/infrastructure`. The store loads the history when the panel first opens for a map, and forgets it when another map loads.
- The lock is the existing one: one AI session at a time, no edits during it. The panel's input and 清空对话 are disabled while a session runs.
- Notices are fixed texts in one table per mode, as `grow-notice.ts` is.

### D12. Editor UI

- **Empty-canvas form.** `TopicForm` gains two modes, 主题 and 粘贴文本, and opens in 主题. The second shows a textarea and an 导入 button, disabled while the text is blank. The form is shown under today's condition: a map with one empty root.
- **Node menu.** A tenth item, 导入文本…, enabled under the `AI 生长` submenu's condition. It opens `ImportDialog`: a textarea, 导入 and 取消.
- **Chat panel.** The header gets a 对话 toggle button. `ChatPanel` is a docked `<aside>` to the right of the canvas; the canvas container becomes a row and the canvas narrows. `NotePanel` keeps its position inside the canvas. The panel is closed by default and its open state is not persisted.
  - It lists the entries, the divider for a summary, the pending turn, a textarea with 发送, a 停止 button during a session, and 清空对话 with a confirmation.
  - Each assistant entry shows the reply. A turn that ended with `done`, and every stored turn read from the history, shows one line of change counts. A turn with status `stopped` or `failed` says so. A summary divider appears from the next history read.
  - User messages are shown as plain text.
  - With `ai-unavailable`, sending is disabled and the panel says AI 未配置.
- **Markdown.** Replies render through one `Markdown` component backed by a renderer that does not interpret raw HTML. Images render as their alt text and links as their text followed by the URL in plain text; no element in a reply can load a remote resource or navigate. The dependency is added in its own task with the justification line and a passing `pnpm licenses:check`.

### D13. Mock scripts

The mock stays the only provider in verification.

- **Import.** The default script sets a title and adds a three-level tree over two turns. Subjects `mock:invalid-first` and `mock:refused` behave as they do for Generate; `mock:error-after-1` emits one op and then a transport error, as it does for Grow. In node scope no script calls `set_title`. The subject is the first line of the pasted text.
- **Chat.** The subject is the message. The default script replies with fixed text and adds one child under the first selected node, or under the primary root. Further subjects: `mock:text-only`, `mock:edit-all` (one op of each kind against the first-level nodes), `mock:invalid-first`, `mock:refused`, `mock:error-after-1`.
- **Summary.** A fixed summary text; the subject `mock:summary-fails` in any covered turn makes it fail.
- The mock emits `usage` with a fixed token count and `activity` before each item, so the budget and idle paths run without a real provider.

### D14. Live acceptance

- The platform live spec keeps its generation and 展开. It then creates a second map, imports a short fixed text through the empty-canvas form, and sends one chat message that asks for one concrete edit. It asserts that the import produced at least one node, that the chat turn produced reply text or at least one edit, and that no notice appeared.
- A new process decision amends 0039 and 0049: a platform live run is one generation, one 展开, one import and one chat turn. The run size is rewritten in every rule source that states it: the four AGENTS places, the CONTEXT forbidden-logic row, `constraints.yaml`, and the spec's header comment and guard message.
- A keyless rehearsal, `AI_PROVIDER=mock pnpm e2e:live`, proves the walk before any paid run. The owner's runs are an acceptance gate, not an agent task.
- The user-provider live mode is unchanged. The live run does not reach summary compaction; only mock evidence covers it.

### D15. Documentation and decisions

Docs land with the task whose work makes them stale.

**Decisions** (numbers are the next free ones at write time):

- **Quota removal (feature).** Supersedes 0048; states the provider-side spending cap as the deployment precondition; cross-links 0044 and 0046.
- **Import mode (architecture).** Whole text in one conversation, staged output, the caps, no stored source, both scopes. Closes the `CONTEXT.md` terminology question.
- **Chat mode and the event port (architecture).** The port yields events (amends 0002); the chat context is the whole map with notes and aliases (amends 0047 for Chat, resolves TECH §10); the op vocabulary; direct application; server-stored history.
- **Context length, compaction and the idle limit (architecture).** The configured context length, calibrated occupancy, summary compaction, note hiding, refusal; idle limit for Import, Chat and Summary (amends 0045).
- **Live run size (process).** Amends 0039 and 0049.

**PRD 0.7:** §4 (the shared principle allows reply text in Chat; the chat context is the whole map); §5 (the 用量 line goes); §9 (the quota entry goes).

**TECH:** §3 (`ai_usage` out; `chat_turns` and `context_tokens` in); §5.1 (the event port and task fields); §5.2 and §5.3 (text, usage, activity, tools per task, the cache breakpoint); §5.4 (the addressable outline, history, the context budget); §5.5 (Import and Chat content rules); §5.6 (text frames); §7 (routes and components); §8 (the new routes, no quota, the new precondition); §9 (the M5 row: 全文导入、对话面板、对话历史与压缩); §10 (resolved).

**Main spec Purpose lines.** A delta cannot change them, so task 12.2 edits three at archive time: `ai-provider` (events, not only TreeOps), `ai-live-acceptance` (no longer only M3's latency) and `provider-settings` (the context length).

**Other files:** CONTEXT (the import term closes; the quota invariant goes; chat history joins the map row); glossary (**Import**, **Chat**, **ChatTurn**, **Context length**, **AiMode** values); AGENTS (the `ai` row, the `account` row, the Critical Paths row and the live run size); `constraints.yaml`; README Known Limitations; `.env.example`.

### Sketch seams under test

- **The event port through each adapter's injected transport** (`tests/support/provider-transport.ts`) **and through the mock.** These are the existing shared provider contract tests. They prove text, usage and activity events, named tool calls, prior messages, the retry rule and both limits without HTTP.
- **The task builders and assemblers as pure functions.** Import caps and title, the chat shadow forest and every rejection, the outline forms, `countChanges`, `renderHistory` and the budget functions need no provider.
- **Migrations 0004–0006 and the chat history store against real Postgres** (`tests/integration/`). This is the only proof of RLS isolation, the cascade, the grants, the check constraint and the absence of `ai_usage`.
- **The store over a mocked `sql`**, following `provider-settings-store.test.ts`, for per-file coverage of statement order and branches.
- **`admitAiRequest` and the route handlers over their real handlers**, with `account-services` and `ai-services` partly mocked, following `src/app/api/ai/generate/route.test.ts`. They prove the check order without the quota, each schema, the frames, the storing rule, and the fit procedure including the summary retry.
- **The editor store with a fake `AiSource` and a fake `ChatHistory`.** It proves the import and chat session rules: the lock, one undo step, no step for a text-only reply, the title rename, partial results, notices and history loading.
- **The mock e2e walks.** Import from the empty canvas and from the node menu; a chat turn with reply and edit, undo, reload showing the stored history, and clearing. They are the one proof that the UI, client, routes and mock work together.

## Not yet specified

- How well real models follow the four chat tools, the "never mention aliases" rule and the summary instruction. The live run proves one chat turn on one model. Tuning waits for the owner's live evidence and real use.
- Whether the estimate's two constants suit scripts other than CJK and Latin. Calibration corrects them after one turn; an uncalibrated first Import in another script may be refused early or accepted late.

## Risks / Trade-offs

- **[No in-app bound on platform spend.]** Registration is open, and Import and Chat are the largest requests. The owner accepted this; the bound is the provider-side spending cap, which is a deployment precondition and not code. The decision record says so in its Consequences.
- **[Pasted text is third-party content.]** Unlike Grow's "the user's own map", an article can carry instructions. Output is still limited to validated tree ops under the target, the instruction marks the text as material, and nothing in a reply can load or navigate (D12).
- **[Chat can delete or move anything except the primary root.]** Every turn is one undo step with exact inverses, and Stop keeps the History group, so one undo restores the map.
- **[Reply text is model output shown to the user and stored.]** It is rendered without raw HTML, images or links, and it reaches the next request only as a prior assistant message.
- **[A summary can lose or distort earlier instructions.]** The turns stay stored and visible; the panel shows where a summary took over; clearing starts again.
- **[Storing after a client abort depends on the runtime finishing work after disconnect.]** The route test and the e2e walk assert a `stopped` turn is stored. If the runtime drops the work, the cost is one missing history entry, not a wrong map.
- **[The stored change counts are what the server sent.]** See D7.
- **[Multi-turn Import bills the pasted text again on providers without input caching.]** Accepted with the whole-text decision; the Anthropic breakpoint removes it for the platform default.
- **[A user who sets a context length above the model's real one gets provider errors instead of compaction.]** The field's help text says to enter the model's real limit.
- **[The event port touches every adapter.]** The swap is mechanical and lands alone (task group 2), with the existing contract tests proving unchanged Generate and Grow behaviour.

## Migration Plan

- `0004` drops `ai_usage`; `0005` and `0006` are additive. All databases are local.
- Rollback is `git revert` of the slice; a reverted `0004` needs `pnpm db:setup` on a local database to bring the table back.
- With no `context_tokens` value, every provider uses 500 000. With no `chat_turns` rows, every map starts with an empty history.
