# Design

## Context

The motivation and the owner's grill outcome are in proposal.md, "Why". The current state that shapes this design:

- **The provider port is topic-shaped.** Three adapters implement `Provider.streamOps({ topic, rootId, signal })`. Each one hard-codes `buildGenerateRequest`, the `add_children` tool and `PRODUCTION_CAPS`, then calls the shared `runTurnLoop`. The loop builds the Generate `OpAssembler`, counts turns, stops on `complete`, and rejects an attempt that emitted no op.
- **`generate()` is the only wrapper around an attempt.** It owns the retry rule, the 120 s limit, caller abort and the `ai.generate` log entry.
- **The generate route has inline plumbing.** `src/app/api/ai/generate/route.ts` runs, in order: the JSON check, the session check, the bounded body read, the schema, `aiServiceFor`, and an inline SSE `eventStream`.
- **The editor store owns the Generate session inline.** `src/contexts/map/application/editor-store/editor-store.ts` holds one lock, one `generate` History group, Stop, a reducer-rejection revert and the fixed notices. The file has 663 physical lines. Under the `max-lines` count, which skips blank and comment lines and allows 700, it has about 527. Adding a second session kind inline would push it toward the limit and mix two flows in one closure.
- **The map-write bound is a literal.** `src/app/api/maps/[id]/route.ts` passes `1_048_576` to `readBoundedBody`. `src/app/server/request-body.ts` exports only `MAX_JSON_BODY_BYTES` (16 KiB).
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
- **Per-item context trimming.** This covers truncating node texts and capping the number of path, sibling or child entries. Revive when a real user's model overflows its context window.
- **A depth limit on the outline.** A valid tree of any depth inside 1 MiB is accepted. Revive together with per-item trimming.
- **Token accounting** (`tokens_in`, `tokens_out`, provider or model columns). Revive when per-token billing is required.
- **A remaining-quota endpoint or display, and a paid tier.** Revive with a paid tier or user feedback.
- **Quota for user-provider requests.** Revive with first-deployment review.
- **Retention or cleanup of `ai_usage` rows.** Revive with first-deployment review.
- **Shortcuts for 换个角度, 精简 and 举例.** These belong to M6.
- **Grow over a multi-node selection.** Revive when a user asks for batch growth.
- **Per-action models and per-action latency targets.** PRD §6 "first node < 8 s" stays the global goal.
- **Lower bounds on child counts.** The 3–7 and 2–4 counts are prompt targets, not server rules (D4).
- **Free-form instructions** ("自由指令", TECH §5.4 item 4). These belong to M5's chat mode.
- **The chat mode's context scope** (TECH §10). PRD §4 changes only for node-level Grow. The chat-mode question stays open for M5.
- **Reordering children, merging children into new nodes, and changing anything above or beside the target.**
- **Notes in the model context.**

## Decisions

### D1. Ownership

- **`ai`** owns the task port, the `AiMode` and `GrowAction` unions, the Grow tasks (instructions, tools, assemblers), the outline renderer and the adapters' task consumption. `ai` never imports `account` or `map`. It keeps importing map's TreeOp types through `ai/acl/map.ts`.
- **`account`** owns the quota ledger: its application port, its Postgres store and migration 0003. This matches CONTEXT ("daily quota ledger"). The ledger uses its own `'generate' | 'grow'` string union and never imports `ai`'s `AiMode`; the composition root translates between them.
- **The counting rule** (count only platform-source requests, after every other check) lives in the composition root's admission step (D8). That step is the only place that sees both the resolved source and the ledger. A separate `ai` policy function would be a one-line predicate with a single caller. The `ai` rows in CONTEXT and AGENTS Module Boundaries drop "quota"; the `account` row keeps the ledger.
- **`map`** owns the AI source port and its HTTP adapter, the AI session module, the Grow session in the editor store, the menu registration and the notices.
- **The composition root `src/app/server/`** owns the shared route plumbing (D8). It is still the only place that constructs adapters, and the only caller of the ledger.

### D2. A task-based provider port

`Provider.streamOps(task: AiTask, signal: AbortSignal): AsyncIterable<TreeOp>` replaces the topic-shaped request. An `AiTask` (in `ai/application`) carries what changes per mode and action:

- `mode: AiMode` (`generate` | `grow`) and, for Grow, `action: GrowAction`. Both unions live in `ai/domain` (task 1.1).
- `system`: a module-constant instruction, so the Claude cache prefix stays byte-stable.
- `user`: the user-turn text.
- `tool`: the one wire tool definition.
- `createAssembler(idFactory)`: a fresh assembler per attempt.
- `maxTurns`: 4 for Generate, 1 for Grow.
- `effort`: `medium` for Generate, `low` for Grow (TECH §5.2). Only the Claude adapter reads it.
- `subject`: the text a deterministic script is chosen by. For Generate it is the topic; for Grow it is the target's text. Only the mock reads it.
- `aliases`: the target's child aliases in order (`c1` … `cN`). Empty for Generate. The Grow assembler and the mock read it.

`generateTask(topic, rootId)` builds today's Generate exactly: its system prompt, tool, caps and 4-turn loop are unchanged, and the existing ai-provider scenarios prove there is no behaviour change. `growTask(action, input)` builds the Grow tasks (D3–D5).

Changes to the shared pieces:

- **The assembler interface generalises.**
  - `assemble(input)` returns `TreeOp[]`: none, one or several. Condense needs several.
  - `complete` stays.
  - A new `accepted` count records tool calls that passed validation.
- **`runTurnLoop` changes its rejection rule.** It now rejects an attempt in which no tool call was accepted, instead of one with zero ops. For Generate the two rules are equivalent, because the first accepted Generate call is the root call, which always emits at least one child. For condense, the new rule lets the keep-all-unchanged case end normally with zero ops.
- **`generate()` keeps its name and its single wrapper role.** It takes the task, and its log entry gains `mode`. The log event stays `ai.generate`.

The adapters change mechanically. They read `system`, `user`, `tool`, `maxTurns` and `effort` from the task instead of from module imports. Task 1.1 routes every adapter-test call through one helper in `tests/support/provider-transport.ts`, so the port swap in task 1.2 edits that helper instead of each call site.

Alternatives:

- **A second port method, `growOps`, in every adapter.** This duplicates three turn loops and trips jscpd.
- **Per-action adapters.** These multiply transports when the transport does not differ.
- **Passing the whole map to the adapters.** The adapters would then know map semantics, and they should stay transports. `subject` and `aliases` are the only Grow facts a non-real adapter needs, so the mock never parses the outline.

### D3. Whole-map context and the outline

The Grow request body is `{ action, targetId, title, roots }`. Each entry of `roots` is an outline tree `{ id, text, children }`. The client sends the editor's in-memory forest, with no notes, colours, collapsed flags or positions. The client sends it because autosave may lag behind the editor (grill: client-assembled, server-validated).

The server validates the body before resolving a provider (schema in `ai/domain`):

- The schema is strict: unknown fields are rejected.
- Every `id` is non-empty and unique across the forest.
- `text` is a string.
- `targetId` names exactly one node.
- `action` is one of the four `GrowAction` values.
- For `condense`, the target has at least two children.
- Validation does not recurse on the JavaScript stack. There is no depth limit: a valid tree of any depth inside 1 MiB is accepted. An invalid one, at any depth, answers 400 and never 500.

`renderOutline(title, roots, targetId)` (`ai/application`) produces the user turn and the alias list:

- The first line is `Map title: <title>`, followed by a one-line legend.
- Then comes one line per node, in depth-first order: the node's depth as a decimal number (a root is `0`), a space, and the text, for example `2 认真听讲`. The primary tree comes first, then each floating tree.
- Depth is a number, not indentation, so each line's prefix stays a few characters long. The rendered outline is linear in the body size at any depth. Indentation would grow with the square of the depth.
- The target's line ends with ` <<TARGET>>`.
- The target's direct children are prefixed `[c1]`, `[c2]` and so on, in order. These aliases are the only ids the model ever sees.
- Nothing is truncated (grill: no per-item trimming). Rendering is iterative, like validation.

Alternatives:

- **Path plus siblings plus children** (PRD §4 before 0.6). The owner chose the whole map, so the model can avoid duplicating other branches.
- **The server reads the stored map.** It would be stale until autosave settles, and it would couple `ai` to `account`.
- **Real node ids in the prompt.** They are long nanoids that models copy unreliably. Aliases keep validation exact.
- **Indented outline.** It is quadratic in depth, so a deep body inside 1 MiB could render hundreds of megabytes.

### D4. Grow tools and assemblers

Each Grow attempt is one model turn, and the instruction asks for exactly one tool call. The turn is judged as follows:

- **The first call decides.** The first call that reaches the assembler is the only one it judges. If that call is invalid, the attempt is invalid output.
- **Later calls are ignored.** Once a call is accepted, the assembler ignores every later call of the turn without inspecting it.
- **Adapter-level malformation still fails the turn, as for Generate.** A later call that is truncated or unparseable, or that names an unknown tool, is caught by the adapters' existing turn-end mapping (TECH §5.2, §5.3) as invalid output.
  - The OpenAI-compatible adapter judges the whole turn before yielding, so nothing was emitted and the single retry applies.
  - On the Claude adapter, an op emitted before an unfinished later call stands, and the session reports `生长中断`.
- **No call at all** is invalid output.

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
- `reframe` on a leaf is allowed; it creates the first children.
- **The counts 3–7 and 2–4 are prompt targets,** as Generate's 3–7 is. The server enforces only the upper bounds, by truncation, and accepts any call with at least one child (decision 0047). A lower bound would turn a short but usable answer into a paid retry.

The Grow `add_children` tool has no `parentId`, so its schema differs from Generate's `add_children`. Each request carries only its own task's tool, so the shared name never appears twice in one request. The definitions live beside the Generate tool in `ai/domain`.

Alternative: **condense through `replace_children` that reuses ids.** It would have to re-send every kept subtree, and a model slip would lose grandchildren silently. With `delete_node` plus `update_node`, the kept subtrees are untouched by construction.

### D5. Grow instructions

There are four module-constant system instructions, one per action. All four share the protocol sentences:

- change the map only through the tool;
- call it exactly once;
- children are plain short phrases of at most 40 characters, with no paragraphs;
- write in the language of the map;
- do not repeat a node that already exists anywhere in the outline;
- how to read the outline legend.

Each instruction then adds its own content rule:

- **expand:** 3–7 mutually exclusive children that break down the target.
- **reframe:** 3–7 children that break down the target along a different dimension from its current children.
- **condense:** keep the essential children, drop redundant or overlapping ones, and optionally shorten kept texts. Refer to children only by their `[cN]` alias.
- **examples:** 2–4 concrete, specific examples of the target.

The outline is the whole user turn.

### D6. Mock Grow scripts

The mock plays Grow scripts through the same `runTurnLoop` and Grow assemblers.

- **Selection.** The task's `action` selects the script. `subject` (the target text) can override it with a reserved value.
- **Inputs.** Condense scripts build their `keep` list from the task's `aliases`. The mock never parses the outline.
- **Determinism.** The texts are fixed; the ids come from the server.

The scripts:

- **expand:** 3 children, `展开 1` to `展开 3`.
- **examples:** 2 children, `例子 1` and `例子 2`.
- **reframe:** 3 children, `角度 1` to `角度 3`.
- **condense:** keep `c1` with the text `精简 1`, and drop the rest.

Reserved target texts:

- `mock:invalid-first`: invalid output on every attempt.
- `mock:refused`: a refusal.
- `mock:error-after-1`: a transport error follows the call. Expand, examples and reframe emit their one op. Condense keeps `c1` as `精简 1` and every other child unchanged: when c1 differs, this emits exactly one `update_node`; when c1 is already `精简 1`, it emits zero ops and the transport error follows the ordinary pre-first-op retry rule.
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
- `mindsprout_app` gets SELECT, INSERT and UPDATE only, and does not own the table.

**Consume.** `consumeAiQuota(userId, mode, limit, at) → 'counted' | 'exceeded'` runs in one RLS transaction as the user. `at` is the request time: the composition root passes `new Date()`, and tests inject a time to cross the day boundary. The transaction:

1. takes a `pg_advisory_xact_lock` keyed on the user id, which serialises one user's concurrent requests across modes;
2. sums `calls` for the user where `day = ($at::timestamptz at time zone 'Asia/Shanghai')::date`;
3. if the sum is below `limit`, upserts `calls = calls + 1` for the row `(user, day, mode)` and returns `counted`. Otherwise it returns `exceeded` without writing.

**When a request is counted.**

- **Check order.** The quota runs after every other route check: 415, 401, 413, 400 and provider resolution (503). It applies only for `source: 'platform'`, which includes the platform mock. A request that passes is counted before its response stream opens. Over the limit, the answer is 429 `{ "error": "quota-exceeded" }`, and no provider is called.
- **What is not counted.** A request that answers any earlier error is not counted, and neither is a user-source request. Under `AI_PROVIDER=mock` every request resolves to the platform mock, so it is counted even when the user has a stored configuration. The connection-test route never consults the quota.
- **Ledger failure fails open** (owner decision 2026-12-06). If the consume transaction throws, for example because the database is unavailable or a statement fails, the request is served uncounted. A `warn` entry `ai.quota.failed` is logged, with no body or user content. Availability wins over the bound for the duration of the outage.
- **No refunds.** Failures, aborts and refusals are not refunded. The single internal retry is part of the same request.

`src/shared/env.ts` reads `AI_DAILY_QUOTA`. It must be a positive integer and defaults to 200. Any other value fails environment loading, naming the variable.

Alternatives:

- **One row per user and day, with one count column per mode.** A single upsert would be atomic without a lock. It is rejected because the owner chose a mode column, and M5's chat mode would then need a migration.
- **A read-then-write without a lock.** Two concurrent requests in different modes could both take the last free call.

### D8. Shared AI route plumbing

The generate route's inline pieces move into `src/app/server/ai-route.ts`, which both routes call.

`admitAiRequest(request, { schema, maxBytes, mode })` runs these checks in order:

1. `requireJson` (415);
2. `requireUser` (401, Session binding);
3. `readBoundedBody` (413);
4. JSON parse and the route's schema (400);
5. `aiServiceFor` (503 `ai-unavailable` / `provider-settings-unavailable`);
6. the quota (429); a ledger failure is logged and the request continues.

It returns either the resolved service with the parsed body, or the error `Response`.

`streamTreeOps(service, task, signal)` produces the existing `op` / `done` / `error` SSE framing, unchanged.

Generate keeps its 16 KiB bound and its body. Grow uses the map-write bound of 1 MiB. That bound becomes `MAX_MAP_BODY_BYTES` in `src/app/server/request-body.ts`, and both the maps route and the grow route use it (task 4.3). Both routes keep the `ai.generate.failed` / `ai.grow.failed` 500 logging pattern.

The admission-order tests (415, 401, 413, 400, 503, 429 and ledger fail-open) live once, in `src/app/server/ai-route.test.ts`. Each route's own test covers only its schema, its bound, its task and its stream.

### D9. Map side: the AI source port and the AI session

**The port.** `GenerateSource` becomes `AiSource`, with two methods:

- `generate(input, signal)`, unchanged;
- `grow({ action, targetId, title, roots }, signal)`, where `action` is the glossary's **GrowAction** union (`'expand' | 'reframe' | 'condense' | 'examples'`), declared by map in its own domain. Map never imports `ai`'s declaration of the same term; the wire value is the shared contract.

Each method keeps the existing end contract. The HTTP adapter shares one SSE reader and one non-200 mapper, and the error class gains two codes:

- 429 maps to `quota-exceeded` for both methods.
- 413 maps to `too-large` for `grow` only. Generate keeps mapping 413 to `provider-error`, so its notice is unchanged; its 16 KiB topic body is already bounded by the editor to 200 code units.

The adapter builds `roots` from the map, keeping only `id`, `text` and `children`.

**The session module, extracted first and then generalized for both modes.** `editor-store/ai-session.ts` is the sole owner of the active AI session token, AI History group, shared `generating` lock, and receive/reject/fail/end/Stop/load-invalidation stale checks for Generate and Grow. `grow.ts` supplies only Grow-specific validation, input, first-op expansion and keep-all behavior: no second session instance, token, group owner, finalizer or `growing` flag. Every ordered refusal runs before group creation or source invocation. The 5.3 pending-cleanup race remains binding on the generalized path. The existing topic-generation store tests and e2e tests prove the initial extraction and prevent regression.

**The Grow session** (`editor-store/grow.ts`) uses that module.

- **Refusals.** These are checked in order, and none of them changes state:
  1. there is no source;
  2. a session is running;
  3. an inline edit is open;
  4. the target does not exist;
  5. the action is `condense` and the target has fewer than two children.
- **Collapsed target.** When the first op arrives, a collapsed target is first expanded with `update_node { collapsed: false }`, inside the same group.
- **Ending with no op.** Completion with no op closes an empty group, which leaves no History entry. For `condense` it then shows the notice `精简完成：没有可精简的内容`.

**Notices.** The table and its rules live in the node-grow spec.

- Grow uses the prefixes `生长失败：` and `生长中断：`.
- `quota-exceeded` has its own fixed text, shared with Generate.
- `too-large` is Grow-only.
- `ai-unavailable` on Grow shows `生长失败：AI 未配置`, then sets the visit-wide flag.

### D10. Menu and shortcut

The `AI 生长` submenu is registered in the menu registry with four items: 展开 (`Ctrl/Cmd+Enter`), 换个角度, 精简 and 举例. Each item acts on the right-clicked node. The submenu is disabled when:

- more than one node is selected;
- a session is running;
- `aiUnavailable` is set.

精简 is also disabled when the target has fewer than two children.

The shortcut is handled in `src/components/canvas/selection-input.tsx`. With exactly one node selected, it runs 展开 on that node, under the same enablement; otherwise it does nothing. Like every canvas shortcut, it is inert while text is being edited.

The existing menu tests assert eight items with `detach` last (`menu.test.ts`, `e2e/context-menu.spec.ts`). The same task updates them to nine items, including the 480 px viewport-fit check.

### D11. Live acceptance

**The spec.** The platform live spec keeps its generation and latency assertions. After the generation completes, it right-clicks the first first-level node and runs 展开. It asserts that:

- the node gains at least one child;
- no notice appears before the session ends.

The 展开 step has its own wait budget inside the server's 120 s limit, separate from the generation's 15 s latency assertion.

**Dense-target actionability addendum (#499).** The first 6.2 attempts showed that an ordinary right-click can stall on a dense real-generated map before any menu action or Grow request. The captured Anthropic trace has a right-click `before` with no `after` and no `/api/ai/grow` network event; the OpenAI trace was overwritten, so only its external timeout is known. A deterministic no-paid 50-node fixture must reproduce that pre-menu stall. The live walk adopts an existing user-facing canvas actionability convention, preferably `适应画布`, only after the same fixture proves RED→GREEN. The permanent default-E2E regression opens the dense target's menu without sending Grow; the live spec keeps its response waiters armed before the action and its 115 s budget unchanged. Recovered map text is not committed; the permanent fixture is an independent sanitized equivalent.

**Rule sources.** Decision 0049 amends 0039: a platform live run is one generation plus one 展开. This run size is written into every rule source that states it today:

- AGENTS: the Daily commands row, Important Development Note 5, the verification matrix row and the "What agents may not do" bullet;
- the CONTEXT forbidden-logic row;
- `constraints.yaml`;
- the header comment and guard message of `e2e/ai-live.spec.ts`;
- decision 0002's Consequences, as a cross-link to 0049.

**Runs.**

- A keyless rehearsal, `AI_PROVIDER=mock pnpm e2e:live`, proves the walk before any paid run.
- The owner then runs the spec once per protocol against dmxapi: `openai-compatible` and `anthropic`. Each run is one generation plus one 展开.
- These runs are an owner acceptance gate, not an agent task.

The user-provider live mode is unchanged.

### D12. Documentation and decisions

Docs land with the task whose work makes them stale.

**Decisions:**

- **0047 (architecture):** the Grow protocol, the task port, the whole-map context, and the counts as prompt targets. It revises PRD §4 for node-level Grow only, and TECH §5.4.
- **0048 (feature):** the daily quota — platform-only, per request, at admission, fail-open on ledger failure, Asia/Shanghai day, default 200. It decides TECH §10's user-key question.
- **0049 (process):** the live run size.

**PRD 0.6:**

- §4: node-level Grow sees the whole map; chat stays open.
- §9: the quota answer.

**TECH:**

- §3: `ai_usage`.
- §5.1: the task port.
- §5.2: the 4-turn and acknowledgement wording scoped to Generate; one turn for Grow.
- §5.3: the user turn and tool come from the task; Grow uses one turn and no acknowledgement.
- §5.4: the whole-map context.
- §5.5: the Grow content rules.
- §8: the quota, the 429 and fail-open on ledger failure; the grow route's checks and its 1 MiB bound.
- §9: the M4 row drops 上下文裁剪.
- §10: the user-key question is removed.

**Other files:**

- **CONTEXT:**
  - the quota invariant lands, with its scope;
  - the AI-mode open term closes with `AiMode`;
  - the map context row names `AiSource`;
  - the `ai` row drops quota.
- **AGENTS:** the Module Boundaries `ai` row drops quota.
- **TECH §7:** the `ai/` directory line drops 配额.
- **Glossary:** **GrowAction** and **AiMode**.
- **README Known Limitations:**
  - "无配额…计划在 M4 提供" is replaced by two entries: no quota for user providers, and no remaining-count display;
  - the local-only line's "任何部署之前必须先有配额" drops the quota and keeps SSRF protection;
  - "只支持在空导图上从一个主题生成，不支持展开" is rewritten for Grow.

### Sketch seams under test

- **`runTurnLoop` with a task, through each adapter's injected transport** (`tests/support/provider-transport.ts`) and through the mock. These are the existing shared provider contract tests, run per task. Without HTTP, they prove that every adapter honours every Grow assembler, the one-turn bound and the unchanged Generate behaviour.
- **The quota ledger plus migration 0003, against real Postgres** (`tests/integration/`). This is the only proof of RLS isolation, grants, the Asia/Shanghai day and atomic consumption under concurrency.
- **The quota ledger's store over a mocked `sql`**, following the `provider-settings-store.test.ts` pattern. This is the unit-coverage seam for the store's statement order and branches; the integration tests carry the behaviour.
- **`admitAiRequest` and both AI routes over their real handlers**, with `account-services` and `ai-services` partly mocked, following `src/app/api/ai/generate/route.test.ts`. They prove:
  - the check order;
  - the 400, 413, 429 and 503 contract, and fail-open on ledger failure;
  - that nothing is counted for user sources or on earlier errors.
- **The editor store with a fake `AiSource`**, following the existing topic-generation store-test pattern. It proves the Grow session rules: refusals, the lock, one undo step, collapse, keep-all, notices and revert.
- **The mock e2e Grow walk.** It runs from the menu to 展开 to undo, and from the shortcut to 展开. It is the one proof that the menu, shortcut, client, route, admission and mock work together.

## Not yet specified

- How well each real model follows the one-call and alias instructions for 换个角度 and 精简. The live runs prove only 展开 on dmxapi's DeepSeek. Tuning the instructions for the other actions waits for owner feedback from real use.

## Risks / Trade-offs

- **[The whole map in every Grow call raises platform token spend.]** The quota bounds the number of calls. The 1 MiB body bounds each call's prompt, because the depth-number outline is linear in the body. Token accounting is a Non-Goal with a revival trigger.
- **[Node text can carry prompt-injection text.]** The text is the user's own map, sent in the user's own session. Output is still validated and limited to the target's children, so injected text cannot touch other nodes.
- **[精简 and 换个角度 remove subtrees.]** The `replace_children` and `delete_node` inverses are exact, so one undo restores the subtrees. Stop keeps partial results, as it does for Generate.
- **[Deeply nested JSON could overflow a recursive validator or renderer.]** Both are iterative. Tests post a valid 20000-level body, which streams, and an invalid one, which answers 400. Neither may answer 500.
- **[A ledger outage leaves platform AI uncounted.]** The owner chose availability over the bound (2026-12-06). The `ai.quota.failed` warn entry makes an outage visible, and a database outage also stops map saves, so it does not go unnoticed. Revisit before the first deployment if spend control must hold through outages.
- **[Advisory-lock contention.]** The lock is held per user for one short transaction, and different users never contend.
- **[e2e and smoke count against the mock quota.]** Both register fresh users per run. A spec that needs a low limit sets `AI_DAILY_QUOTA` for its own server; no existing spec does.
- **[Two session kinds in one store closure become hard to review.]** The AI session is extracted before any Grow code lands (task 5.3).

## Migration Plan

- Migration 0003 is additive: a new table, its policy and explicit grants.
- Rollback is `git revert` of the slice, plus dropping `ai_usage` on local databases. Nothing is deployed.
- With no `ai_usage` rows, every user starts the day at zero. `AI_DAILY_QUOTA` unset means 200.
