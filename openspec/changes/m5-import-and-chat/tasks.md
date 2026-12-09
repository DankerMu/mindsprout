# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D1:

- The event port, the `AiMode` union, the Import, Chat and Summary tasks, the outline renderer, the two request schemas, change counting, history rendering and the budget functions belong to `ai`.
- The `AiSource` port and its events, the import and chat sessions, the chat panel state, the `ChatHistory` port and its entry type, the menu and the notices belong to `map`.
- The Postgres chat history store and the provider settings field belong to `account`. The store reaches `map` types only through `account/acl/map.ts`.
- `ai` never imports `account` or `map`; it reaches map types only through `ai/acl/map.ts`.
- Only `src/app/server/` loads stored history, runs the fit procedure and stores a turn.
- Components never import infrastructure.

**Tests and docs.**

- TDD is required, and coverage is at least 90% per file. Every new `src/**` file ships its paired test.
- Each task lands the docs that its own work makes stale (design D15). Its verify clause names those doc lines.
- **Critical Paths.** These are `db/migrations/`, `src/contexts/account/`, `src/contexts/ai/infrastructure/providers/`, `src/app/api/`, `src/app/server/`, `.github/workflows/`, `constraints.yaml`, `AGENTS.md`, `scripts/e2e-server.mjs` and `playwright.config.ts`.
  - A task that edits one of them flags this in its PR.
  - Account and migration tasks attach real-Postgres `pnpm test:integration` evidence.
  - Tasks that touch `.github/workflows/`, `constraints.yaml`, `AGENTS.md` or the e2e configuration attach `pnpm test:guardrails` evidence.
- A task with a user-visible change adds one changeset.

**No real key.** Every agent task verifies with the mock provider or with injected wire fixtures. The only exception is 11.2, the owner's opt-in live run under decision 0039 as amended by this change. 11.2 is an owner acceptance gate, not an agent issue.

**Verification tiers.**

| Tier        | What it is                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------- |
| unit        | Vitest in node or jsdom; the per-file coverage gate.                                           |
| integration | `pnpm test:integration` against real Postgres (RLS, grants, migrations).                       |
| contract    | `pnpm test:contract` (OpenAPI snapshot).                                                       |
| smoke       | `pnpm dev:bg && pnpm smoke` (hurl). The verification server forces the mock.                   |
| e2e         | `pnpm e2e` or `pnpm verify-ui "<title>"` (Playwright, own server and database, mock provider). |
| rehearsal   | `AI_PROVIDER=mock pnpm e2e:live`: the live spec's walk with no key.                            |
| live        | `pnpm e2e:live`, run locally by the owner with the owner's key (11.2).                         |

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. A task's verify clause covers every scenario of the requirements mapped to it.

**Ordering.** Every edge below is a real dependency:

1. These have no prerequisites: 5.1, 6.1, 8.1, 10.4 and 12.1.
2. Quota removal:
   - 1.1 needs 12.1.
   - 1.2 needs 1.1.
   - 1.3 needs 1.1.
   - 1.4 needs 1.3.
3. Event port:
   - 2.1 needs 12.1.
   - 2.2 needs 2.1.
   - 2.3 needs 2.2.
   - 2.4 needs 2.1.
   - 2.5 needs 2.4.
   - 2.6 needs 2.1.
4. Import task:
   - 3.1 needs 2.2.
   - 3.2 needs 3.1 and 2.5.
   - 3.3 needs 3.2.
5. Import API: 4.1 needs 1.1 and 3.3.
6. Import in the editor:
   - 5.2 needs 5.1.
   - 5.3 needs 5.2.
   - 5.4 needs 5.2.
   - 5.5 needs 4.1, 5.3 and 5.4.
7. Chat task:
   - 6.2 needs 2.2.
   - 6.3 needs 2.3, 2.5, 6.1 and 6.2.
   - 6.4 needs 2.3 and 2.5.
   - 6.5 needs 6.3 and 6.4.
8. Chat history:
   - 7.1 needs 1.3 and 12.1.
   - 7.2 has no prerequisite beyond 12.1.
   - 7.3 needs 7.1 and 7.2.
   - 7.4 needs 7.3.
9. Context budget:
   - 8.2 needs 12.1.
   - 8.3 needs 7.1.
   - 8.4 needs 8.2 and 8.3.
   - 8.5 needs 8.4.
   - 8.6 needs 5.1.
   - 8.7 needs 4.1, 8.1, 8.2 and 8.6.
10. Chat API:
    - 9.1 needs 1.1 and 6.5.
    - 9.2 needs 7.3, 8.1 and 9.1.
    - 9.3 needs 8.1, 8.2, 8.6 and 9.2.
11. Chat in the editor:
    - 10.1 needs 7.2.
    - 10.2 needs 5.1 and 10.1.
    - 10.3 needs 8.6 and 10.2.
    - 10.5 needs 7.4, 10.3 and 10.4.
    - 10.6 needs 7.4, 9.2 and 10.5.
12. Live:
    - 11.1 needs 5.5, 10.6 and 12.1.
    - 11.2 needs every task except 12.2.
13. 12.2 needs 11.2.

## 1. Remove the daily quota

- [ ] 1.1 Stop counting on the AI routes (design D2, D10).
  - `admitAiRequest` loses its quota step and no longer needs a mode for counting. `POST /api/ai/generate` and `POST /api/ai/grow` never answer 429.
  - Remove the 429 `quota-exceeded` responses of both paths from `schemas/openapi.yaml` and regenerate the contract snapshot, reviewing the hunk.
  - Remove the 429 case from `smoke/api.hurl`.
  - Docs: TECH §8, where the quota bullet is replaced by the provider-side spending cap precondition and the generate and grow bullets drop the quota; README Known Limitations.
  - Verify (unit): the admission-order test in `src/app/server/ai-route.test.ts` proves 415, 401, 413, 400 and 503 in order and that no ledger is called; each route test proves a platform-source request streams with no count.
  - Verify (contract, smoke): `pnpm test:contract` passes with the reviewed snapshot; `pnpm dev:bg && pnpm smoke` passes with two consecutive platform generations by one user.
- [ ] 1.2 Drop the quota from the editor client.
  - Remove the `quota-exceeded` error code from the map-side AI error, the HTTP 429 mapping in `HttpAiSource`, and the quota notices of Generate and Grow.
  - An unexpected 429 now maps like any other non-200 status.
  - The notice requirements are renamed by this change (`topic-generation` "Generation failure notices use fixed texts", `node-grow` "Grow failure notices use fixed texts"); update the code comments and test titles that cite the old names.
  - Verify (unit): the `HttpAiSource` status-mapping tests; the Generate and Grow notice tables have no quota entry; `grep -rn "quota" src/contexts/map src/components` finds nothing.
- [ ] 1.3 Delete the ledger.
  - Delete the `ConsumeAiQuota` port, `PostgresAiQuotaStore`, their wiring in `account-services`, and `AI_DAILY_QUOTA` in `src/shared/env.ts` and `.env.example`.
  - Add `db/migrations/0004_drop_ai_usage.sql`, which drops `ai_usage`.
  - Replace `tests/integration/ai-daily-quota-schema.test.ts` with one assertion that the table is absent after migrating.
  - Docs: TECH §3 (the `ai_usage` row goes); CONTEXT (the quota invariant goes); AGENTS (the `account` row drops "quota ledger"; the Critical Paths row drops "quota logic"); `docs/engineering/architecture-discipline.md` where it names the quota.
  - Verify (integration): after `pnpm db:migrate` on a fresh database and on one that had `ai_usage`, the table does not exist; the migration atomicity suite still passes.
  - Verify (unit): `src/shared/env.test.ts` has no quota case; `grep -rn "quota\|AI_DAILY_QUOTA" src/ db/ .env.example` finds nothing; `pnpm test:guardrails`, `pnpm docs:check` and `pnpm exec knip` pass.
- [ ] 1.4 Remove `AI_DAILY_QUOTA` from scripts and workflows.
  - Delete its mentions in `scripts/dev-bg.sh`, `scripts/test-guardrails.sh` and `.github/workflows/ci.yml`.
  - Verify: `grep -rn "AI_DAILY_QUOTA" scripts/ .github/ package.json` finds nothing; `pnpm test:guardrails` passes; `pnpm dev:bg && pnpm smoke` passes.

Suggested fixture level: expanded - 1.1 changes the shared admission path of two public routes, 1.3 drops a table and edits `account`, and 1.4 edits gate-integrity files.
Minimal mergeable slice: 1.1 - once admission stops calling the ledger, the routes are green with the ledger still present; 1.2, 1.3 and 1.4 each delete a part that nothing reaches any more.

## 2. Event port (ai)

- [ ] 2.1 Replace `streamOps` with `streamEvents` (design D3).
  - Add `AiEvent` to `ai/application`. Every adapter and the mock wrap each op as an `op` event. `generate()` and the route stream consume events; `streamTreeOps` becomes `streamAiEvents` with unchanged frames.
  - Route every adapter-test call through the existing helper in `tests/support/provider-transport.ts`, so the swap edits the helper and not each call site.
  - Rename the tracing span to `ai.streamEvents`.
  - Docs: TECH §5.1 (the port signature); decision 0002's Consequences cross-link to the new chat decision.
  - Verify (unit): the shared provider contract tests pass unchanged in behaviour for Generate and every Grow action on all three providers; both route tests pass with unchanged frames.
- [ ] 2.2 Let a task carry several tools.
  - `AiTask.tools` replaces `tool`. A turn item carries the tool name, and `OpAssembler.assemble` receives `{ name, input }`. A call to a tool the task did not offer is a `ProviderOutputError`.
  - Adapters send every tool of the task, and send none for an empty list.
  - Generate and each Grow action pass their one tool; their assemblers ignore the name after checking it.
  - Docs: TECH §5.1 (task fields), §5.2 and §5.3 (tools come from the task's list).
  - Verify (unit): contract tests for a two-tool task on each adapter (both definitions on the wire; calls arrive with their names in order), a zero-tool task, and an unoffered tool name rejected; Generate and Grow behaviour unchanged.
- [ ] 2.3 Add reply text and prior messages.
  - `AiTask.text` and `AiTask.messages`. With `text: true`, each adapter forwards text deltas as `text` events in arrival order relative to ops; with `false` it discards them as today. Prior messages are sent before the task's user message.
  - `runTurnLoop` accepts an attempt with text and no accepted call for a text task only.
  - `generate()` retries only while no `op` and no `text` event was emitted.
  - Docs: TECH §5.1 (retry rule), §5.2 and §5.3 (text handling).
  - Verify (unit): per adapter, text deltas forwarded for a text task and absent for Generate; prior messages on the wire in order; a text-only attempt accepted for a text task and rejected for Generate; a transport error after one text delta is not retried; a transport error before any event is retried once.
- [ ] 2.4 Report usage and activity.
  - Each adapter emits `usage` once per model turn with the input token count, cached input included, when the provider reports one, and `activity` for every chunk received, before any buffering.
  - The mock emits a fixed `usage` and an `activity` before each item.
  - `generate()` passes `usage` to its caller and consumes `activity`. The route stream frames neither.
  - Docs: TECH §5.2 and §5.3.
  - Verify (unit): per adapter, usage from a fixture that reports it and none from one that does not; activity observed while the OpenAI-compatible adapter is still buffering a turn; no `usage` or `activity` frame from either route.
- [ ] 2.5 Add the per-task limit.
  - `AiTask.limit` is `total` or `idle`, both using the existing 120 s constant. `generate()` restarts the idle timer on every event from the adapter. Generate and Grow tasks set `total`.
  - Docs: TECH §5.1 (生成总时限 becomes the two limits); decision 0045 cross-link.
  - Verify (unit, fake timers): a `total` task times out at 120 s despite steady activity; an `idle` task survives 10 minutes of steady activity and times out 120 s after the last event; the retry shares the `total` timer as today; both end with `timeout`.
- [ ] 2.6 Put a cache breakpoint on the first user message in the Anthropic adapter.
  - Read the SDK's prompt-caching reference before writing the request shape.
  - Docs: TECH §5.2.
  - Verify (unit): the request fixture for a two-turn task carries the breakpoint on the first user message in both turns and keeps the system breakpoint.

Suggested fixture level: expanded - every task edits `src/contexts/ai/infrastructure/providers/` (Critical Path) and the shared loop that carries Generate and Grow.
Minimal mergeable slice: 2.1 - the rename and wrapping are mechanical and the unchanged contract tests prove it alone. 2.2 to 2.6 each add one port fact on top.

## 3. Import task (ai)

- [ ] 3.1 Add the Import tools and assembler (design D5).
  - `AiMode` gains `import`.
  - `set_title` and `add_children` tool definitions and their strict input schemas in `ai/domain`; `IMPORT_CAPS = { depth: 4, perParent: 10, total: 200 }`.
  - The Import assembler reuses the Generate assembler with these caps, counted from the target over new nodes only. It accepts `set_title` once in map scope, rejects it in node scope and on a second call, and never reports `complete`.
  - Verify (unit): caps at each of the three limits; a call under a dropped node dropped silently; `set_title` once, twice, and in node scope; unknown parent and reused temporary id rejected; every created id fresh.
- [ ] 3.2 Add the Import instruction, `importTask` and `importRequestSchema`.
  - Map scope: the user message is the pasted text; tools `set_title` and `add_children`. Node scope: the target-form outline followed by the pasted text; tool `add_children`.
  - `text: false`, `limit: 'idle'`, `maxTurns` 8, effort `medium`. The subject is the first line of the text.
  - The schema is strict: non-blank `text`, `scope`, `targetId`, `title`, `roots`; unique ids; target present; map scope requires the first root, childless, with no other root. Validation is iterative, as Grow's is.
  - Docs: TECH §5.5 (Import content rules).
  - Verify (unit): the task fields per scope; the schema's accept and reject cases, including a 20 000-level valid body.
- [ ] 3.3 Add the mock Import scripts (design D13).
  - The default script sets a title and adds a three-level tree over two turns. `mock:invalid-first`, `mock:refused` and `mock:error-after-1` behave as for Generate.
  - Verify (unit): each script through `createMockProvider` and the Import task in both scopes; in node scope the default script emits no `update_node`.

Suggested fixture level: compact - pure task code in `ai` behind the port proven in group 2; the mock is the only provider file touched.
Minimal mergeable slice: 3.1 - the tools and assembler are pure and unreferenced until 3.2 builds the task.

## 4. Import API (app)

- [ ] 4.1 Add `POST /api/ai/import` (design D10).
  - `admitAiRequest` with `importRequestSchema` and the 1 MiB bound, then `streamAiEvents` with the Import task. Frames are `op`, `done` `{}` and `error`.
  - A client abort stops the provider call. Failures log `ai.import.failed` with no pasted text, title or node text.
  - Register the route in `schemas/openapi.yaml` (`ImportRequest`), add its smoke entries (401, 400, 200) and its `constraints.yaml` `verification.key_api_routes` line.
  - Docs: TECH §7 and §8 (the route).
  - Verify (unit): schema, bound, task and stream in the route's own test; abort; the log redaction.
  - Verify (contract, smoke): `pnpm test:contract` with the reviewed snapshot; `pnpm dev:bg && pnpm smoke`; `pnpm test:guardrails` for the `constraints.yaml` line.

Suggested fixture level: expanded - a new public route under `src/app/api/` that accepts third-party text, plus a `constraints.yaml` line.
Minimal mergeable slice: atomic - the route, its contract entry and its smoke entry are one registration (AGENTS "Where new behavior goes"); none is green without the others.

## 5. Import in the editor (map)

- [ ] 5.1 Make `AiSource` yield events (design D11).
  - `AiSourceEvent` in `map/domain`; `generate` and `grow` yield `op` events; `HttpAiSource` and `createAiSession` consume them. No behaviour changes.
  - Verify (unit): the existing `HttpAiSource`, Generate and Grow store tests pass with the event shape; a frame of an unknown event type is still `provider-error`.
- [ ] 5.2 Add the import session.
  - `AiSource.importText` and its `HttpAiSource` request (POST `/api/ai/import`, 413 mapped to `too-large`).
  - The store's `importText` action: map scope needs the single empty root; node scope needs one known node; both refuse during a session or while editing.
  - One History group labelled `import`. In map scope, an `update_node` on the primary root renames a map still titled 新导图. In node scope a collapsed target is expanded inside the group.
  - Stop and failures keep applied ops; a reducer rejection rolls the group back.
  - The fixed import notices in their own table.
  - Verify (unit, fake `AiSource`): each refusal; one undo step restoring the exact map in both scopes; the rename and the no-rename cases; collapsed target; Stop; each failure code's notice.
- [ ] 5.3 Add the 粘贴文本 mode to the empty-canvas form (design D12).
  - `TopicForm` gains the two modes, a textarea and 导入, disabled while the text is blank. The display condition is unchanged.
  - Docs: README Known Limitations; one changeset.
  - Verify (unit, jsdom): mode switch, blank text, submit calls the store with map scope, `ai-unavailable` state.
- [ ] 5.4 Add 导入文本… to the node menu, with its dialog.
  - A tenth menu item under the `AI 生长` enablement rule; `ImportDialog` with a textarea, 导入 and 取消; submit calls the store with node scope for the right-clicked node.
  - Update `menu.test.ts` and `e2e/context-menu.spec.ts` to ten items; keep the menu inside the 640×480 viewport case.
  - Docs: one changeset.
  - Verify (unit): enablement for one node, several nodes, a running session and `ai-unavailable`; dialog submit and cancel.
  - Verify (e2e): `pnpm verify-ui "Menu on the primary root"` with a screenshot and zero console errors.
- [ ] 5.5 Add the mock e2e import walk.
  - Empty canvas: paste, import, the title and tree appear, one undo restores the empty map, the reopened map shows the saved tree.
  - Node menu: import under a node with existing children; the old children stay first.
  - Stop mid-import keeps the partial tree.
  - Verify (e2e): `pnpm verify-ui "text-import"` while iterating, then the complete `pnpm e2e` once; screenshots in `.run/ui-evidence/`; zero console errors.

Suggested fixture level: expanded - 5.1 rewires the event shape under both existing sessions, and 5.2 adds a session whose undo and rollback must restore the map exactly.
Minimal mergeable slice: 5.1 - the event shape is mechanical and green alone. 5.2 builds on it; 5.3 and 5.4 are independent entries; 5.5 needs the route.

## 6. Chat task (ai)

- [ ] 6.1 Add the addressable form to `renderOutline` (design D4).
  - `renderOutline(title, roots, options)`: the target form is today's output byte for byte; the addressable form gives every node `[nN]` in pre-order with `<<COLOR>>`, `<<NOTE>>`, `<<NOTE HIDDEN>>` and `<<SELECTED>>` markers and its own legend.
  - `hideNotes` keeps notes on selected nodes only and returns the set of nodes whose note was hidden.
  - Docs: TECH §5.4.
  - Verify (unit): Grow's outline snapshot unchanged; aliases in pre-order across the primary and floating trees; a note containing newlines, `<`, `>` and `[`; `hideNotes` with and without a selection; a 20 000-level forest renders iteratively.
- [ ] 6.2 Add the Chat tools and assembler (design D6).
  - The four tool definitions and strict input schemas in `ai/domain`.
  - The assembler resolves `[nN]` aliases and temporary ids, emits `add_children`, `update_node`, `delete_node` and `move_node`, and keeps a shadow forest.
  - It rejects: an unknown or deleted reference, a descendant of a deleted node, a duplicate temporary id (including one equal to an alias), an `index` beyond the destination's child count, deleting or moving the primary root, a move under the node itself or a descendant, a note change on a hidden note, an unknown colour token, and an `update_node` with no field.
  - Verify (unit): one case per emitted op kind, including a reorder within one parent and a reference to a node created earlier in the attempt; one case per rejection; every emitted op accepted by the map reducer against the same forest.
- [ ] 6.3 Add the Chat instruction, `chatTask`, `chatRequestSchema`, `countChanges` and `renderHistory`.
  - `AiMode` gains `chat`. The user message is the addressable outline followed by the message; prior messages come from `renderHistory(turns)`, and a summary opens the user message.
  - `text: true`, `limit: 'idle'`, `maxTurns` 8, effort `medium`. The subject is the message.
  - The schema is strict: `mapId`, non-blank `message`, `title`, `roots` with optional `note` and `color`, `selectedIds` each present; unique ids; iterative validation.
  - `countChanges(ops)` returns `{ added, updated, deleted, moved }`, counting nested created nodes.
  - `renderHistory` yields each turn's user text and an assistant message of the reply text plus a bracketed count line, so roles always alternate. It never emits tool calls.
  - Docs: TECH §5.4 (history) and §5.5 (Chat content rules).
  - Verify (unit): task fields; schema accept and reject cases; `countChanges` over each op kind and a nested subtree; `renderHistory` with and without a summary, and for `stopped` and `failed` turns.
- [ ] 6.4 Add the Summary task (design D8).
  - `AiMode` gains `summary`. `summaryTask(previousSummary, turns)` has no tools, `text: true`, `limit: 'idle'`, one turn, effort `low`, and a fixed instruction.
  - Verify (unit): the task fields; the input text with and without a previous summary.
- [ ] 6.5 Add the mock Chat and Summary scripts (design D13).
  - Chat: the default script, `mock:text-only`, `mock:edit-all`, `mock:invalid-first`, `mock:refused` and `mock:error-after-1`. Summary: a fixed text, and failure when a covered turn carries `mock:summary-fails`.
  - Verify (unit): each script through `createMockProvider` and its task; `mock:edit-all` yields ops the reducer accepts.

Suggested fixture level: expanded - 6.2 is the only guard between model output and destructive ops on a user's map, and 6.1 changes the renderer Grow depends on.
Minimal mergeable slice: 6.1 - the renderer change is pure and Grow's snapshot proves it alone. 6.2 and 6.4 are independent pure additions; 6.3 joins them; 6.5 follows.

## 7. Chat history

- [ ] 7.1 Add migration `0005_chat_turns.sql` (design D7).
  - The table, its foreign key to `maps (owner_id, id)` with cascade, the `kind` and `status` checks, forced RLS with the owner policy, grants `select, insert, delete`, and the `(owner_id, map_id, id)` index.
  - Docs: TECH §3; `docs/engineering/database.md`.
  - Verify (integration): schema; a second user sees and can write nothing; deleting a map deletes its rows; an `update` is refused for the app role; a row with an unknown kind or status is refused; migration atomicity.
- [ ] 7.2 Add the chat entry types and the `ChatHistory` port in `map/domain`.
  - `ChatEntry` (turn or summary marker), `ChatChanges`, the turn status union, and the port with `list(mapId)` and `clear(mapId)`.
  - Docs: glossary (**ChatTurn**).
  - Verify (unit): the entry parser accepts both kinds and rejects an unknown kind or status.
- [ ] 7.3 Add the Postgres chat history store.
  - `PostgresChatHistoryStore.forUser(userId)` in `account/infrastructure`: `append` (turn or summary), `list` (panel view), `modelView` (latest summary text plus later turns, with the calibration pair of the latest turn that has one) and `clear`. Every call sets the transaction-local identity first.
  - Re-export through `account/acl/map.ts`; wire in `account-services`.
  - Verify (unit, mocked `sql`): statement order and branches, per-file coverage.
  - Verify (integration): append then list; the model view before and after a summary row; clear; isolation between two users.
- [ ] 7.4 Add `GET` and `DELETE /api/maps/{id}/chat`.
  - Both require a session and the Session binding and answer 404 `not-found` for a map the user does not own. `GET` answers `{ entries }` oldest first, never with summary text. `DELETE` answers 204, also when empty, after the JSON content-type check used by the other `DELETE` routes.
  - Register both in `schemas/openapi.yaml`, with smoke entries and the `constraints.yaml` key-route line.
  - Docs: TECH §7 and §8.
  - Verify (unit): auth, binding mismatch, 404, shapes, empty clear.
  - Verify (contract, smoke): `pnpm test:contract`; `pnpm dev:bg && pnpm smoke`; `pnpm test:guardrails`.

Suggested fixture level: expanded - a new table of user content under RLS, an `account` store and two public routes.
Minimal mergeable slice: 7.2 - the types and port are pure and merge alone. 7.1 is an additive migration that also merges alone; 7.3 joins them; 7.4 exposes the store.

## 8. Context budget

- [ ] 8.1 Add the budget functions in `ai/application` (design D8).
  - `estimateTokens(text)`, `calibration(pair)` with the 0.25–4 clamp and ratio 1 without a pair, and `fits(text, ratio, contextTokens)` at 80%.
  - Docs: TECH §5.4.
  - Verify (unit): ASCII, CJK and mixed text; the clamp at both ends; the boundary at exactly 80%.
- [ ] 8.2 Add `AI_CONTEXT_TOKENS` and carry `contextTokens` on the resolved service.
  - A positive integer in `src/shared/env.ts`, default 500 000, in `.env.example`. The platform and mock services carry it; a user service carries 500 000 until 8.4.
  - Docs: TECH §5.1 (配置来源).
  - Verify (unit): env accept, default and reject cases; the resolved value for each source.
- [ ] 8.3 Add migration `0006_user_provider_context_tokens.sql` and the stored setting.
  - `context_tokens integer` with a check of 1 000 to 10 000 000. The provider settings schema, the stored row and the view gain the optional `contextTokens`.
  - Docs: TECH §3; `docs/engineering/database.md`.
  - Verify (integration): the column and its check at both bounds; existing rows read as absent.
  - Verify (unit): schema bounds; the store's statements; the view with and without a value.
- [ ] 8.4 Expose the setting on the provider settings routes and use it.
  - `GET` and `PUT /api/settings/provider` carry `contextTokens`; an out-of-range value is 400 `invalid-input`. The user service resolves to the stored value or 500 000.
  - Update `schemas/openapi.yaml` and the smoke entries.
  - Docs: TECH §8.
  - Verify (unit): route tests for save, read, clear and the bounds; the resolved service value.
  - Verify (contract, smoke): `pnpm test:contract`; `pnpm dev:bg && pnpm smoke`.
- [ ] 8.5 Add the 上下文长度 field to the settings page.
  - An optional numeric field with help text that asks for the model's real limit and states the default.
  - Docs: one changeset.
  - Verify (unit, jsdom): empty, valid and invalid input; the saved value shown on reload.
  - Verify (e2e): `pnpm verify-ui "settings"` with a screenshot and zero console errors.
- [ ] 8.6 Teach the client the two new error codes.
  - The map-side AI error and the `HttpAiSource` error-frame schema accept `context-too-large` and `summary-failed`; add their fixed notices for Import and Chat.
  - Verify (unit): both frames map to their codes instead of `provider-error`; the notice tables.
- [ ] 8.7 Check the fit in the import route.
  - Before the provider call, the stream checks the Import request with ratio 1 against the service's `contextTokens` and sends `error` `context-too-large` when it does not fit.
  - Add the error code to the route's contract.
  - Verify (unit): a request that fits streams; one that does not sends the error frame and calls no provider.
  - Verify (contract): `pnpm test:contract`.

Suggested fixture level: expanded - `account`, a migration, a public settings route and the rule that decides whether a paid provider call happens.
Minimal mergeable slice: 8.1 - the three functions are pure and merge alone. 8.2, 8.3 and 8.6 are independent of each other; 8.4, 8.5 and 8.7 consume them.

## 9. Chat API (app)

- [ ] 9.1 Add `POST /api/ai/chat` (design D10).
  - `admitAiRequest` with `chatRequestSchema` and the 1 MiB bound, with a 404 `not-found` check for the map row between the schema and provider resolution.
  - The stream runs the Chat task with no prior messages and frames `op`, `text` `{ delta }`, `done` `{ changes }` and `error`. Nothing is stored yet.
  - A client abort stops the provider call. Failures log `ai.chat.failed` with no message, reply, title, node text or note.
  - Register the route in `schemas/openapi.yaml` (`ChatRequest`), with smoke entries (401, 400, 404, 200) and the `constraints.yaml` key-route line.
  - Docs: TECH §5.6, §7 and §8.
  - Verify (unit): the 404 position in the check order; frames for the default, `mock:text-only` and `mock:edit-all` scripts; abort; log redaction.
  - Verify (contract, smoke): `pnpm test:contract`; `pnpm dev:bg && pnpm smoke`; `pnpm test:guardrails`.
- [ ] 9.2 Store the turn and replay the stored history (design D7).
  - The task's prior messages come from the store's model view through `renderHistory`.
  - When the stream ends the route appends a `turn` row: `completed` on a normal end; `stopped` on client abort and `failed` on failure, each only if a `text` or `op` event had been sent; nothing otherwise. The row carries the texts, `countChanges` of the sent ops, the request's estimate and the first reported input tokens.
  - Verify (unit): each of the five outcomes; the second request of a map carries the first turn as prior messages; the row exists before the `done` or `error` frame is sent; a storing failure is logged without content and the terminal frame is still sent.
- [ ] 9.3 Run the fit procedure in the chat stream (design D8).
  - Build with full notes; if it does not fit and there are turns after the latest summary, run the Summary task (its only retry is the shared one), append a `summary` row and rebuild; then rebuild with `hideNotes`; then send `error` `context-too-large`. A summary that still fails sends `error` `summary-failed` and stores nothing.
  - The ratio comes from `calibration` over the store's latest pair.
  - Add both error codes to the route's contract.
  - Verify (unit, small `contextTokens`): fits at once; fits after a summary, with the summary row stored and later requests using it; the summary failing once then succeeding; failing twice; fits only with hidden notes, and a note edit on a hidden note then fails the attempt; refusal; a provider that reports no usage uses ratio 1.
  - Verify (contract): `pnpm test:contract`.

Suggested fixture level: expanded - a public route that streams model text, writes user content to the database and can call the provider twice.
Minimal mergeable slice: 9.1 - the route with its contract and smoke entries streams a turn without storage and is green alone. 9.2 adds storage; 9.3 adds the fit procedure.

## 10. Chat in the editor

- [ ] 10.1 Add the HTTP `ChatHistory` adapter in `map/infrastructure`.
  - `list` and `clear` over the two routes, with the Session binding header and the existing status mapping for 401 and 404.
  - Verify (unit): request shapes, parsing, each status.
- [ ] 10.2 Add the chat session core (design D11).
  - `AiSource.chat` and its `HttpAiSource` request, parsing `text` frames and the `done` changes.
  - Store state for the panel: open flag, entries, pending turn. The `sendChat` action takes the selection, opens a History group labelled `chat`, applies ops, appends text deltas and, on the changes event, turns the pending turn into an entry.
  - It refuses during a session, while editing and on a blank message. Stop keeps applied ops and the partial reply.
  - Verify (unit, fake `AiSource`): one undo step for a turn with edits; no History entry for a text-only reply; text accumulation order; the lock against Generate, Grow and Import; Stop.
- [ ] 10.3 Add the chat failure paths, history loading and clearing.
  - Each failure code's fixed notice; a failure with nothing received leaves the message for resending; a reducer rejection rolls the turn back.
  - The store loads the history through `ChatHistory` when the panel first opens for a map, forgets it when another map loads, and clears it through the port.
  - Verify (unit, fake `AiSource` and `ChatHistory`): every code; partial and empty failures; rollback; load once per map; load failure; clear; clear refused during a session.
- [ ] 10.4 Add the `Markdown` component and its renderer dependency (design D12).
  - One component for reply text. It interprets no raw HTML, renders images as their alt text and links as their text followed by the URL, and emits no element that loads a remote resource or navigates.
  - The PR carries the dependency justification line.
  - Verify (unit, jsdom): headings, lists, emphasis and code; a `<script>` and an inline event handler rendered as text; an image and a link produce no `img` or `a` element.
  - Verify: `pnpm licenses:check` and `pnpm exec knip` pass.
- [ ] 10.5 Add the chat panel and the docked layout.
  - The header 对话 toggle; `ChatPanel` as a docked aside; the canvas container as a row; `NotePanel` unchanged inside the canvas. Closed by default, not persisted.
  - The entry list with the summary divider, the pending turn, the change-count line, `stopped` and `failed` labels, the textarea with 发送, 停止 during a session, 清空对话 with a confirmation, and the `ai-unavailable` state.
  - Docs: README Known Limitations; one changeset.
  - Verify (unit, jsdom): toggle; each entry kind; disabled states; confirm and cancel of clearing.
  - Verify (e2e): `pnpm verify-ui "chat-panel"` with a screenshot of the open panel beside a note card and zero console errors.
- [ ] 10.6 Add the mock e2e chat walk.
  - Send a message with a node selected: the reply streams, a child appears, one undo removes it.
  - `mock:text-only` leaves the map and the undo stack unchanged.
  - `mock:edit-all` applies one op of each kind; the saved map matches.
  - Reload shows the stored turns; 清空对话 empties the panel and the reloaded history.
  - Stop mid-turn shows the turn as stopped after reload.
  - Verify (e2e): `pnpm verify-ui "chat-panel"` while iterating, then the complete `pnpm e2e` once; screenshots in `.run/ui-evidence/`; zero console errors.

Suggested fixture level: expanded - a session that applies destructive ops from a model under the shared lock, plus rendering of untrusted model text.
Minimal mergeable slice: 10.1 - the adapter is green against fakes alone. 10.4 is independent; 10.2 and 10.3 build the session; 10.5 joins them; 10.6 needs the routes.

## 11. Live acceptance

- [ ] 11.1 Extend the platform live spec `e2e/ai-live.spec.ts` (design D14).
  - After the generation and 展开, it creates a second map, imports a short fixed text through the empty-canvas form, and sends one chat message that asks for one concrete edit.
  - It asserts at least one imported node, reply text or at least one edit for the chat turn, and no notice. It prints the import and chat timings without thresholds.
  - Implement the live-run decision in every rule source: the four AGENTS places, the CONTEXT forbidden-logic row, `constraints.yaml`, and the spec's header comment and guard message.
  - Verify:
    - (rehearsal) `AI_PROVIDER=mock pnpm e2e:live` passes through the chat turn.
    - The default `pnpm e2e` collects no live spec and reports no skipped test.
    - A grep over `AGENTS.md`, `CONTEXT.md`, `constraints.yaml` and `e2e/` finds no platform run size without "one import + one chat turn", outside the decisions' own history.
    - `pnpm test:guardrails`, `pnpm docs:check` and `pnpm decisions:check` pass.
- [ ] 11.2 Owner acceptance gate, not an agent issue. The owner runs `pnpm e2e:live` once per protocol against the platform provider. Each run is one generation, one 展开, one import and one chat turn.
  - Verify: both runs pass; the first-node, completion, 展开, import and chat timings are recorded in the Epic.

Suggested fixture level: expanded - gate integrity (`AGENTS.md`, `constraints.yaml`, the e2e live configuration) and the only path that spends a real key.
Minimal mergeable slice: 11.1 - the spec and rule-source change is proven by the keyless rehearsal. 11.2 is evidence only.

## 12. Decisions and documentation

- [ ] 12.1 Add the proposed decision records and the vocabulary (design D15).
  - Records, each in `decisions/proposed/` with the next free number: quota removal (supersedes 0048; cross-links 0044 and 0046); Import mode; Chat mode and the event port (amends 0002 and 0047); context length, compaction and the idle limit (amends 0045); live run size (amends 0039 and 0049). Follow `.claude/skills/decision-record-lifecycle/SKILL.md`, including the supersession search.
  - Glossary: **Import**, **Chat**, **Context length**; **AiMode** lists `import`, `chat` and `summary`. CONTEXT closes the import terminology question.
  - PRD 0.7: §4, §5 and §9. TECH §9 (the M5 row) and §10 (resolved).
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; content evidence names the supersession-search result and the reciprocal links.
- [ ] 12.2 Move the records to `decisions/implemented/` together with the live evidence; move 0048 to its superseded zone.
  - Edit the Purpose lines of the main specs `ai-provider`, `ai-live-acceptance` and `provider-settings`, which a delta cannot change.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; a grep over `docs/`, `README.md`, `CONTEXT.md` and `AGENTS.md` finds none of `每日配额`, `AI_DAILY_QUOTA`, `quota-exceeded`, `分块提炼`, `最近 10 轮` and `emits TreeOps only`, outside the PRD's version-history line and `docs/stage-pipeline-log.jsonl`.

Suggested fixture level: none - documentation and decision records only; the checks are the docs and decisions gates.
Minimal mergeable slice: 12.1 - the proposed records and the vocabulary merge alone. 12.2 waits for the live evidence.

## Spec coverage

Each requirement of this change, with the tasks that prove its scenarios. Removed requirements name the task that deletes the behaviour.

| Capability           | Requirement                                                                 | Tasks         |
| -------------------- | --------------------------------------------------------------------------- | ------------- |
| `ai-daily-quota`     | Platform AI requests are limited per user per day (removed)                 | 1.1           |
| `ai-daily-quota`     | Only admitted platform requests are counted (removed)                       | 1.1           |
| `ai-daily-quota`     | A ledger failure does not block AI (removed)                                | 1.1           |
| `ai-daily-quota`     | Counting is atomic per user (removed)                                       | 1.3           |
| `ai-daily-quota`     | The day follows Asia/Shanghai (removed)                                     | 1.3           |
| `ai-daily-quota`     | The limit comes from server environment (removed)                           | 1.3, 1.4      |
| `ai-daily-quota`     | Usage is stored per user, day and mode under RLS (removed)                  | 1.3           |
| `ai-generate-api`    | Success streams op events and exactly one terminal event                    | 1.1           |
| `ai-generate-api`    | Generate published contract matches                                         | 1.1           |
| `ai-generate-api`    | Generate answers 429 over the daily quota (removed)                         | 1.1           |
| `ai-generate-api`    | Published contract matches (removed)                                        | 1.1           |
| `ai-grow-api`        | Grow accepts only JSON from a signed-in session                             | 1.1           |
| `ai-grow-api`        | Grow JSON body is byte-bounded at 1 MiB                                     | 1.1           |
| `ai-grow-api`        | Grow request body is validated before streaming                             | 1.1           |
| `ai-grow-api`        | Grow published contract matches                                             | 1.1           |
| `ai-grow-api`        | Grow answers 429 over the daily quota (removed)                             | 1.1           |
| `topic-generation`   | Generation failure notices use fixed texts                                  | 1.2           |
| `topic-generation`   | Failure notices use fixed texts (removed)                                   | 1.2           |
| `topic-generation`   | Topic input appears only on an empty map                                    | 5.3, 10.2     |
| `node-grow`          | Grow failure notices use fixed texts                                        | 1.2           |
| `node-grow`          | Grow notices use fixed texts (removed)                                      | 1.2           |
| `node-grow`          | Grow is offered on any single node                                          | 5.2, 10.2     |
| `node-grow`          | Generation and Grow share one session lock                                  | 5.2, 10.2     |
| `ai-provider`        | The provider port streams events                                            | 2.1, 2.3, 2.4 |
| `ai-provider`        | A task carries its tools and prior messages                                 | 2.2, 2.3, 2.6 |
| `ai-provider`        | A text task may answer in words only                                        | 2.3           |
| `ai-provider`        | Failed attempts retry once only before the first op                         | 2.3, 2.4      |
| `ai-provider`        | Generation has a total time limit                                           | 2.5           |
| `ai-provider`        | Import, Chat and Summary have an idle time limit                            | 2.5           |
| `ai-provider`        | Import emits only validated ops under the target                            | 3.1, 3.2      |
| `ai-provider`        | Import is bounded by truncation                                             | 3.1           |
| `ai-provider`        | Import runs until the model stops                                           | 3.2           |
| `ai-provider`        | Import instruction states one contract                                      | 3.2           |
| `ai-provider`        | Chat sees the whole map as an addressable outline                           | 6.1, 6.3      |
| `ai-provider`        | Chat emits only validated ops through four tools                            | 6.2           |
| `ai-provider`        | Chat turns are bounded                                                      | 6.3           |
| `ai-provider`        | Chat instruction states one contract                                        | 6.3           |
| `ai-provider`        | Chat changes are counted once                                               | 6.3           |
| `ai-provider`        | Prior chat turns are rendered as messages                                   | 6.3           |
| `ai-provider`        | The Summary task condenses earlier conversation                             | 6.4           |
| `ai-provider`        | Mock Import, Chat and Summary scripts are deterministic                     | 2.4, 3.3, 6.5 |
| `ai-provider`        | Errors never leak provider detail or user input                             | 3.2, 6.3      |
| `ai-provider`        | Every adapter honours the same provider contract                            | 6.3           |
| `ai-provider`        | User endpoint responses are byte-bounded                                    | 6.3           |
| `ai-import-api`      | Import accepts only JSON from a signed-in session                           | 4.1           |
| `ai-import-api`      | Import JSON body is byte-bounded at 1 MiB                                   | 4.1           |
| `ai-import-api`      | Import request body is validated before streaming                           | 3.2, 4.1      |
| `ai-import-api`      | Import resolves its provider like Generate and has no quota                 | 4.1           |
| `ai-import-api`      | An import that does not fit the context is refused before the provider call | 8.7           |
| `ai-import-api`      | Import streams op events and exactly one terminal event                     | 4.1           |
| `ai-import-api`      | Import ops only add nodes under the target                                  | 3.1, 4.1      |
| `ai-import-api`      | Import output is truncated at its caps                                      | 3.1, 4.1      |
| `ai-import-api`      | The pasted text is neither stored nor logged                                | 4.1           |
| `ai-import-api`      | Import published contract matches                                           | 4.1, 8.7      |
| `text-import`        | The empty-canvas form imports pasted text                                   | 5.3           |
| `text-import`        | The node menu imports pasted text under a node                              | 5.4           |
| `text-import`        | The import request carries the text and the outline                         | 5.2           |
| `text-import`        | Nothing changes before the first import op                                  | 5.2           |
| `text-import`        | A map-scope import names the map                                            | 5.2           |
| `text-import`        | A node-scope import appends under the target                                | 5.2           |
| `text-import`        | An import is one undo step                                                  | 5.2           |
| `text-import`        | Import shares the AI session lock                                           | 5.2           |
| `text-import`        | Stop, interruption and leaving keep partial import results                  | 5.2, 5.5      |
| `text-import`        | A rejected import op reverts the whole import                               | 5.2           |
| `text-import`        | Import failure notices use fixed texts                                      | 5.2, 8.6      |
| `text-import`        | Imported content is saved by autosave                                       | 5.5           |
| `canvas-editing`     | Context menu                                                                | 5.4           |
| `chat-history`       | A map's chat history is an append-only list of turns and summaries          | 7.1, 7.3      |
| `chat-history`       | Chat history is isolated per user by row-level security                     | 7.1, 7.3      |
| `chat-history`       | Deleting a map deletes its chat history                                     | 7.1           |
| `chat-history`       | The model sees the latest summary and the turns after it                    | 7.3           |
| `chat-history`       | The panel sees every turn and where summaries took over                     | 7.2, 7.3, 7.4 |
| `chat-history`       | History read route                                                          | 7.4           |
| `chat-history`       | History clear route                                                         | 7.4           |
| `chat-history`       | History routes published contract matches                                   | 7.4           |
| `ai-context-budget`  | The context length is configured with the model                             | 8.2, 8.4      |
| `ai-context-budget`  | Occupancy is estimated from the request text                                | 8.1           |
| `ai-context-budget`  | Chat occupancy is calibrated by the map's last reported usage               | 8.1, 9.3      |
| `ai-context-budget`  | A request fits within four fifths of the context length                     | 8.1           |
| `ai-context-budget`  | Each chat turn records its estimate and reported usage                      | 9.2           |
| `ai-context-budget`  | A chat that does not fit is compacted in a fixed order                      | 9.3           |
| `ai-context-budget`  | A summary covers the model's view and leaves the turns stored               | 7.3, 9.3      |
| `ai-context-budget`  | An import that does not fit is refused                                      | 8.7           |
| `provider-settings`  | A user has at most one provider configuration                               | 8.3           |
| `provider-settings`  | Settings API                                                                | 8.4           |
| `provider-settings`  | Settings page                                                               | 8.5           |
| `ai-chat-api`        | Chat accepts only JSON from a signed-in session                             | 9.1           |
| `ai-chat-api`        | Chat JSON body is byte-bounded at 1 MiB                                     | 9.1           |
| `ai-chat-api`        | Chat request body is validated before streaming                             | 6.3, 9.1      |
| `ai-chat-api`        | Chat requires a map the user owns                                           | 9.1           |
| `ai-chat-api`        | Chat resolves its provider like Generate and has no quota                   | 9.1           |
| `ai-chat-api`        | Chat streams reply text, ops and exactly one terminal event                 | 9.1           |
| `ai-chat-api`        | Chat ops stay within the chat vocabulary                                    | 6.2, 9.1      |
| `ai-chat-api`        | Chat refusals for context are error events                                  | 9.3           |
| `ai-chat-api`        | The client can stop a chat                                                  | 9.1           |
| `ai-chat-api`        | A chat turn is stored when its stream ends                                  | 9.2           |
| `ai-chat-api`        | Chat logs carry no conversation or map text                                 | 9.1           |
| `ai-chat-api`        | Chat published contract matches                                             | 9.1, 9.3      |
| `chat-panel`         | The 对话 button opens a docked chat panel                                   | 10.5          |
| `chat-panel`         | The stored history loads when the panel first opens for a map               | 10.3, 10.5    |
| `chat-panel`         | The panel lists turns and summary dividers                                  | 10.5          |
| `chat-panel`         | Sending a message starts a chat session                                     | 10.2, 10.5    |
| `chat-panel`         | Chat shares the AI session lock                                             | 10.2          |
| `chat-panel`         | A chat turn is one undo step                                                | 10.2          |
| `chat-panel`         | Stop and leaving keep the applied edits                                     | 10.2, 10.6    |
| `chat-panel`         | A failed chat keeps what arrived                                            | 10.3          |
| `chat-panel`         | A rejected chat op rolls the turn back                                      | 10.3          |
| `chat-panel`         | Chat notices use fixed texts                                                | 8.6, 10.3     |
| `chat-panel`         | The panel shows when AI is unavailable                                      | 10.3, 10.5    |
| `chat-panel`         | 清空对话 clears the map's history after confirmation                        | 10.3, 10.5    |
| `chat-panel`         | Replies render as Markdown that cannot load or navigate                     | 10.4          |
| `chat-panel`         | Chat edits are saved by autosave                                            | 10.6          |
| `ai-live-acceptance` | Platform live spec checks the latency acceptance                            | 11.1, 11.2    |
