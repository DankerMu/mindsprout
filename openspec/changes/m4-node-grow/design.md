# Design

## Context

See proposal.md, "Why", for the motivation and the owner's grill outcome. The current state that shapes this design:

- **The provider port is topic-shaped.** `Provider.streamOps({ topic, rootId, signal })` is implemented by three adapters. Each one hard-codes `buildGenerateRequest`, the `add_children` tool and `PRODUCTION_CAPS`, then calls the shared `runTurnLoop`. The loop builds the Generate `OpAssembler`, counts turns, stops on `complete`, and rejects an attempt that emitted no op.
- **`generate()` is the only wrapper around an attempt.** It owns the retry rule, the 120 s limit, caller abort and the `ai.generate` log entry.
- **The generate route has inline plumbing.** `src/app/api/ai/generate/route.ts` runs the JSON check, session check, bounded body read and schema, then `aiServiceFor`, then an inline SSE `eventStream`.
- **The editor store is near its size limit.** `src/contexts/map/application/editor-store/editor-store.ts` holds the Generate session: one lock, one `generate` History group, Stop, a reducer-rejection revert, and fixed notices. It is 663 lines against the 700-line `max-lines` gate.
- **Two reducer facts matter:**
  - `replace_children` swaps the whole child list. A reused id must carry its full subtree. The inverse restores the old children exactly.
  - History drops an empty group without creating an entry.
- **Verification users are fresh per run.** Smoke and e2e register a new user each time (`smoke/api.hurl` uses `smoke-{{newUuid}}`), so a per-user daily quota does not starve verification.

## Goals / Non-Goals

**Goals:**

- Four Grow actions on any single node, streamed through the existing reducer. Each Grow session is one undo step and follows the Generate session rules.
- One provider pipeline for Generate and Grow. Every action uses the same adapters, turn loop, retry, time limit, abort and logging. There are no parallel copies.
- A per-user daily request quota for platform-source requests, enforced before any provider call on both AI routes.
- Generate's behaviour is unchanged apart from the 429 answer.

**Non-Goals:**

- **SSRF protection and the user-response bound beyond decision 0046.** Revive when first-deployment preparation starts.
- **Per-item context trimming.** That means truncating node texts, or capping the number of path, sibling or child entries. Revive when a real user's model overflows its context window.
- **Token accounting** (`tokens_in`, `tokens_out`, provider or model columns). Revive when per-token billing is required.
- **A remaining-quota endpoint or display, and a paid tier.** Revive with a paid tier or user feedback.
- **Quota for user-provider requests.** Revive with first-deployment review.
- **Retention or cleanup of `ai_usage` rows.** Revive with first-deployment review.
- **Shortcuts for 换个角度, 精简 and 举例.** These belong to M6.
- **Grow over a multi-node selection.** Revive when a user asks for batch growth.
- **Per-action models, and per-action latency targets.** PRD §6 "first node < 8 s" stays the global goal.
- **Free-form instructions** ("自由指令", TECH §5.4 item 4). Those belong to M5's chat mode.
- **Reordering children, merging children into new nodes, and changing anything above or beside the target.**
- **Notes in the model context.**

## Decisions

### D1. Ownership

- **`ai`** owns the task port, the Grow tasks (instructions, tools, assemblers), the outline serialiser and the adapters' task consumption. `ai` never imports `account` or `map`; it keeps importing map's TreeOp types through `ai/acl/map.ts`.
- **`account`** owns the quota ledger: its application port, its Postgres store and migration 0003. This matches CONTEXT ("daily quota ledger"). `ai` keeps the quota policy, which decides when a request is counted. The composition root `src/app/server/` applies that policy by calling the ledger.
- **`map`** owns the AI source port and its HTTP adapter, the AI session module and the Grow session in the editor store, the menu registration and the notices.
- **The composition root `src/app/server/`** owns shared route plumbing (D8), and is still the only place that constructs adapters.

### D2. A task-based provider port

`Provider.streamOps(task: AiTask, signal: AbortSignal): AsyncIterable<TreeOp>` replaces the topic-shaped request. An `AiTask` (in `ai/application`) carries what changes per mode and action:

- `mode: AiMode` (`generate` | `grow`) and, for Grow, `action: GrowAction`;
- `system`: a module-constant instruction, so the Claude cache prefix stays byte-stable;
- `user`: the user-turn text;
- `tool`: the one wire tool definition;
- `createAssembler(idFactory)`: a fresh assembler per attempt;
- `maxTurns`: 4 for Generate and 1 for Grow;
- `effort`: `medium` for Generate and `low` for Grow (TECH §5.2). Only the Claude adapter reads it.

`generateTask(topic, rootId)` builds today's Generate exactly. Its system prompt, tool, caps and 4-turn loop are unchanged. The existing ai-provider scenarios prove there is no behaviour change. `growTask(action, context)` builds the Grow tasks (D3–D5).

Changes to the shared pieces:

- **The assembler interface generalises.**
  - `assemble(input)` returns `TreeOp[]`: none, one, or several. Several are needed for condense.
  - `complete` stays.
  - A new `accepted` count records tool calls that passed validation.
- **`runTurnLoop` changes its rejection rule.** It now rejects an attempt in which no tool call was accepted, instead of one with zero ops. For Generate the two rules are equivalent: the first accepted Generate call is the root call, which always emits at least one child. For condense, the new rule lets the keep-all-unchanged case end normally with zero ops.
- **`generate()` keeps its name and its single wrapper role.** It takes the task, and its log entry gains `mode`. The log event stays `ai.generate`.

The adapters change mechanically: they read `system`, `user`, `tool`, `maxTurns` and `effort` from the task instead of from module imports.

Alternatives:

- **A second port method, `growOps`, in every adapter.** This duplicates three turn loops and trips jscpd.
- **Per-action adapters.** These multiply transports for no transport difference.
- **Passing the whole map to the adapters.** Adapters would then know map semantics, and they should stay transports.

### D3. Whole-map context and the outline

The Grow request body is `{ action, targetId, title, roots }`. Each entry of `roots` is an outline tree `{ id, text, children }`. The client sends the editor's in-memory forest. It sends no notes, colours, collapsed flags or positions. The client sends the map because autosave may lag behind the editor (grill: client-assembled, server-validated).

The server validates the body before resolving a provider:

- The schema is strict: unknown fields are rejected.
- Every `id` is non-empty and unique across the forest.
- `text` is a string.
- `targetId` names exactly one node.
- `action` is one of the four `GrowAction` values.
- For `condense`, the target has at least two children.
- Validation does not recurse on the JavaScript stack. An arbitrarily deep body inside 1 MiB answers 400, never 500.

`renderOutline(title, roots, targetId)` (`ai/application`) produces the user turn:

- a first line `Map title: <title>`;
- then one line per node: `- ` plus the text, indented two spaces per level. The primary tree comes first; floating trees follow, each starting at indent 0.
- The target's line ends with ` <<TARGET>>`.
- The target's direct children are prefixed `[c1]`, `[c2]`, and so on, in order. These aliases are the only ids the model ever sees.
- Nothing is truncated (grill: no per-item trimming).

Alternatives:

- **Path plus siblings plus children (PRD §4 before 0.6).** The owner chose the whole map, so the model can avoid duplicating other branches.
- **Server reads the stored map.** It would be stale until autosave settles, and it would couple `ai` to `account`.
- **Real node ids in the prompt.** They are long nanoids that models copy unreliably. Aliases keep validation exact.

### D4. Grow tools and assemblers

Each Grow attempt is one model turn. The instruction asks for exactly one tool call. The first accepted call is used. Any later call in the same turn is dropped silently, like a truncated child. If no call is accepted, the output is invalid.

| action     | tool               | input                              | ops emitted                                                                                                                                         | bound                                  |
| ---------- | ------------------ | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `expand`   | `add_children`     | `{ children: [{ text }] }`, min 1  | one `add_children { parentId: target }`, appended (no index), fresh ids                                                                             | first 7 kept                           |
| `examples` | `add_children`     | same                               | same                                                                                                                                                | first 4 kept                           |
| `reframe`  | `replace_children` | `{ children: [{ text }] }`, min 1  | one `replace_children { parentId: target }`, all fresh ids                                                                                          | first 7 kept                           |
| `condense` | `keep_children`    | `{ keep: [{ id, text? }] }`, min 1 | `update_node { id, text }` for each kept child whose given text differs, in child order; then `delete_node` for each child not kept, in child order | keep ids must be known aliases, unique |

Assembler rules:

- Texts must be non-empty. The server does not cap text length; the instruction asks for at most 40 characters.
- For `condense`, an unknown alias, a duplicate alias or empty text is invalid output.
- A `condense` that keeps every child with unchanged text emits no op. The call is still accepted, so the attempt ends normally.
- `reframe` on a leaf is allowed. It simply creates the first children.

The Grow `add_children` tool has no `parentId`, so its schema differs from Generate's `add_children`. Each request carries only its own task's tool, so the shared name never appears twice in one request. The definitions live beside the Generate tool in `ai/domain`.

Alternative: **condense through `replace_children` that reuses ids.** It would have to re-send every kept subtree, and a model slip would lose grandchildren silently. `delete_node` plus `update_node` leave the kept subtrees untouched by construction.

### D5. Grow instructions

There are four module-constant system instructions, one per action. All four share the protocol sentences:

- change the map only through the tool;
- call it exactly once;
- children are plain short phrases of at most 40 characters, with no paragraphs;
- write in the language of the map;
- do not repeat a node that already exists anywhere in the outline.

Each instruction then adds its own content rule:

- **expand:** 3–7 children that break down the target, mutually exclusive.
- **reframe:** 3–7 children that break down the target along a different dimension from its current children.
- **condense:** keep the essential children, drop redundant or overlapping ones, and optionally shorten kept texts. Refer to children only by their `[cN]` alias.
- **examples:** 2–4 concrete, specific examples of the target.

The outline is the whole user turn.

### D6. Mock Grow scripts

The mock plays Grow scripts through the same `runTurnLoop` and Grow assemblers. The script is selected by action. A reserved target text overrides it. The texts are deterministic; ids come from the server.

- **expand:** 3 children, `展开 1` to `展开 3`.
- **examples:** 2 children, `例子 1` and `例子 2`.
- **reframe:** 3 children, `角度 1` to `角度 3`.
- **condense:** keep `c1` with the text `精简 1`, and drop the rest.

Reserved target texts:

- `mock:invalid-first`: invalid output on every attempt.
- `mock:refused`: a refusal.
- `mock:error-after-1`: one op, then a transport error. For condense, that op is its first op.
- `mock:keep-all`: condense keeps every child unchanged.

Pacing is the existing 150 ms per op.

### D7. The daily quota ledger

**Migration `0003_ai_usage.sql`** creates `ai_usage`:

- `user_id uuid` references `users`, on delete cascade.
- `day date`.
- `mode text`, checked to be `generate` or `grow`.
- `calls integer`, checked `> 0`.
- All columns are not null. The primary key is `(user_id, day, mode)`.
- RLS is enabled and forced. The policy `ai_usage_owner` uses `user_id = nullif(current_setting('app.user_id', true), '')::uuid` for both USING and WITH CHECK.
- `mindsprout_app` gets SELECT, INSERT and UPDATE only. It does not own the table.

**Consume.** `consumeAiQuota(userId, mode, limit, at) → 'counted' | 'exceeded'` runs in one RLS transaction as the user. `at` is the request time: the composition root passes `new Date()`, and tests inject the time to cross the day boundary.

1. `pg_advisory_xact_lock` keyed on the user id serialises one user's concurrent requests across modes.
2. It sums `calls` for the user and `day = ($at::timestamptz at time zone 'Asia/Shanghai')::date`.
3. If the sum is below `limit`, it upserts `calls = calls + 1` for the row `(user, day, mode)` and returns `counted`. Otherwise it returns `exceeded` without writing.

**When a request is counted.**

- **Check order.** Every route check runs first: 415, then 401, then 413, then 400, then provider resolution (503). The quota comes after all of them, and only for `source: 'platform'`, which includes the platform mock. A request that passes is counted before its response stream opens. Over the limit, the answer is 429 `{ "error": "quota-exceeded" }` and no provider is called.
- **What is not counted.** A request that answers any earlier error is not counted, and neither is a user-source request. The connection test route never consults the quota.
- **No refunds.** Failures, aborts and refusals are not refunded. The single internal retry is part of the same request.

`AI_DAILY_QUOTA` is read by `src/shared/env.ts`. It must be a positive integer and defaults to 200. Any other value fails environment loading and names the variable.

Alternatives:

- **One row per user and day, with one count column per mode.** A single upsert would be atomic with no lock. It was rejected because the owner chose a mode column, and M5's chat mode would then need a migration.
- **A read-then-write without a lock.** Two concurrent requests in different modes could both pass the last free call.

### D8. Shared AI route plumbing

The generate route's inline pieces move into `src/app/server/ai-route.ts`. Both routes call it:

- `admitAiRequest(request, { schema, maxBytes, mode })` runs, in order:
  1. `requireJson` (415);
  2. `requireUser` (401, Session binding);
  3. `readBoundedBody` (413);
  4. JSON parse and the route's schema (400);
  5. `aiServiceFor` (503 `ai-unavailable` / `provider-settings-unavailable`);
  6. the quota (429).

  It returns either the resolved service with the parsed body, or the error `Response`.

- `streamTreeOps(service, task, signal)` produces the existing `op` / `done` / `error` SSE framing, unchanged.

Generate keeps its 16 KiB bound and its body. Grow uses `MAX_MAP_BODY_BYTES` (1 MiB, the map-write bound). Both routes keep the `ai.generate.failed` / `ai.grow.failed` 500 logging pattern.

### D9. Map side: the AI source port and the AI session

**The port.** `GenerateSource` becomes `AiSource` with two methods:

- `generate(input, signal)`, unchanged;
- `grow({ action, targetId, title, roots }, signal)`.

Each method keeps the existing end contract. The HTTP adapter shares one SSE reader and one non-200 mapper. The mapper adds two codes, and the error class gains them:

- 429 maps to `quota-exceeded`;
- 413 maps to `too-large`.

The adapter builds `roots` from the map by keeping only `id`, `text` and `children`.

**The session module, extracted first.** The session machinery moves out of `editor-store.ts` into `editor-store/ai-session.ts` with no behaviour change: the session token, lock, group, receive, reject, fail and end paths. The existing topic-generation store and e2e tests prove the move.

**The Grow session** (`editor-store/grow.ts`) uses that module.

- Refusals, checked in order, change no state:
  1. there is no source;
  2. a session is running;
  3. an inline edit is open;
  4. the target does not exist;
  5. the action is `condense` and the target has fewer than two children.
- When the first op arrives, a collapsed target is first expanded with `update_node { collapsed: false }`, inside the same group.
- Completion that ends with no op closes an empty group, which leaves no History entry. For `condense` it then shows the notice `精简完成：没有可精简的内容`.

**Notices.** The table and its rules live in the node-grow spec:

- Grow uses the prefixes `生长失败：` and `生长中断：`.
- `quota-exceeded` has its own fixed text, shared with Generate.
- `too-large` is Grow-only.

### D10. Menu and shortcut

The `AI 生长` submenu is registered in the menu registry with four items: 展开 (`Ctrl/Cmd+Enter`), 换个角度, 精简, 举例. Each item acts on the right-clicked node. The submenu is disabled in any of these cases:

- more than one node is selected;
- a session is running;
- `aiUnavailable` is set.

精简 is also disabled when the target has fewer than two children.

The shortcut is handled in `src/components/canvas/selection-input.tsx`. With exactly one node selected, it runs 展开 on that node, under the same enablement. Otherwise it does nothing. Like every canvas shortcut, it is inert while editing text.

### D11. Live acceptance

The platform live spec keeps its generation and latency assertions. After the generation completes, it right-clicks the first first-level node and runs 展开. It asserts that the node gains at least one child, and that no notice appears before the session ends.

Decision 0049 amends 0039: a platform live run is one generation plus one 展开. The same run size goes into AGENTS Important Development Note 5, the verification matrix row, the CONTEXT forbidden-logic row and `constraints.yaml`. The user-provider live mode is unchanged.

### D12. Documentation and decisions

Docs land with the task whose work makes them stale:

- **Decision 0047 (architecture).** The Grow protocol, the task port and the whole-map context. It revises PRD §4 and TECH §5.4.
- **Decision 0048 (feature).** The daily quota: platform-only, per request, at admission, Asia/Shanghai day, default 200. It decides TECH §10's user-key question.
- **Decision 0049 (process).** The live run size.
- **PRD 0.6.** §4 and §9.
- **TECH.** §3 `ai_usage`; §5.1 the task port; §5.2 Grow effort; §5.4 the whole-map context; §8 the quota and the 429; §9 unchanged; §10 the user-key question removed.
- **CONTEXT.** The quota invariant lands with its scope; the AI-mode open term is closed with `AiMode`; the map context row names `AiSource`.
- **Glossary.** **GrowAction** and **AiMode**.
- **README Known Limitations.** No quota for user providers; no remaining-count display.

### Sketch seams under test

- **`runTurnLoop` with a task, through each adapter's injected transport** (`tests/support/provider-transport.ts`) and through the mock. These are the existing shared provider contract tests, run per task. They prove that every adapter honours every Grow assembler, the one-turn bound and the unchanged Generate behaviour without HTTP.
- **The quota ledger plus migration 0003, against real Postgres** (`tests/integration/`). This is the only proof of RLS isolation, grants, the Asia/Shanghai day and atomic consumption under concurrency.
- **Both AI routes over their real handlers**, with `account-services` and `ai-services` partly mocked, following `src/app/api/ai/generate/route.test.ts`. These prove the check order, the 400/413/429/503 contract, and that nothing is counted for user sources or on earlier errors.
- **The editor store with a fake `AiSource`**, the existing topic-generation store-test pattern. This proves the Grow session rules: refusals, lock, one undo step, collapse, keep-all, notices and revert.
- **The mock e2e Grow walk.** It goes from menu to 展开 to undo, and from the shortcut to 展开. It is the one proof that menu, shortcut, client, route, admission and mock work together.

## Not yet specified

- How well each real model follows the one-call and alias instructions for 换个角度 and 精简. The single live 展开 run proves only 展开 on dmxapi's DeepSeek. Tuning the instructions for the other actions waits for owner feedback from real use.

## Risks / Trade-offs

- **[The whole map in every Grow call raises platform token spend.]** The quota bounds calls, and the 1 MiB body bounds each call. Token accounting is a Non-Goal with a revival trigger.
- **[Node text can carry prompt-injection text.]** The text is the user's own map, sent to the user's own session. Output is still validated and limited to the target's children, so injected text cannot touch other nodes.
- **[精简 and 换个角度 remove subtrees.]** One undo restores them exactly; the `replace_children` inverse and the `delete_node` inverses are exact. Stop keeps partial results, as Generate does.
- **[Deeply nested JSON could overflow a recursive validator.]** Validation is iterative, and a test posts a deeply nested body inside 1 MiB that must answer 400.
- **[Advisory-lock contention.]** The lock is held per user for one short transaction, and different users never contend.
- **[e2e and smoke count against the mock quota.]** Both register fresh users per run. A spec that needs a low limit sets `AI_DAILY_QUOTA` for its own server, which no existing spec does.
- **[The editor store crosses 700 lines.]** The AI session is extracted before any Grow code lands (task 5.2).

## Migration Plan

- Migration 0003 is additive: a new table, its policy and explicit grants.
- Rollback is `git revert` of the slice, plus dropping `ai_usage` on local databases. Nothing is deployed.
- Without any `ai_usage` rows, every user starts the day at zero. `AI_DAILY_QUOTA` unset means 200.
