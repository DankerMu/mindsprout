# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D1:

- The event port, the `AiMode` union, the Import, Chat and Summary tasks, the outline renderer, the two request schemas, change counting, history rendering and the budget functions belong to `ai`.
- The `AiSource` port and its events, the map-side AI error codes, the import and chat sessions, the chat panel state, the `ChatHistory` port and its entry type, the menu and the notices belong to `map`.
- The Postgres chat history store and the provider settings field belong to `account`. The store reaches `map` types only through `account/acl/map.ts`.
- `ai` never imports `account` or `map`; it reaches map types only through `ai/acl/map.ts`.
- Only `src/app/server/` loads stored history, runs the fit procedure and stores a turn.
- A notice table is exhaustive over the codes its mode can receive. A task that widens the map-side error union excludes the new codes, by type, from every notice table that exists when it lands and whose mode cannot receive them. No task adds an entry to a table that a later task creates.
- Components never import infrastructure.

**Tests and docs.**

- TDD is required, and coverage is at least 90% per file. Every new `src/**` file ships its paired test.
- Each task lands the docs that its own work makes stale (design D15). Its verify clause names those doc lines.
- Each stale phrase in a rule source (`AGENTS.md`, `CONTEXT.md`, `docs/engineering/architecture-discipline.md`, TECH) has one owning task, named in that task's Docs line. One table row may hold several such phrases with different owners. The grep in 12.2 only asserts the end state; it owns no edit.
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

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. A task's verify clause covers every scenario of the requirements mapped to it. Four tasks have no row: 5.1 and 8.6 change shared types without adding behaviour of their own, and 12.1 and 12.2 are documentation.

**Ordering.** Every edge below is a real dependency:

1. These have no prerequisites: 5.1, 6.1, 6.3, 6.4, 8.1, 10.7 and 12.1.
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
   - 2.7 needs 2.4.
   - 2.8 needs 2.4 and 2.7.
4. Import task:
   - 3.1 needs 2.2.
   - 3.2 needs 2.3 (`AiTask.text`), 2.5 (`AiTask.limit`) and 3.1.
   - 3.3 needs 2.4 (the mock's usage and activity), 2.6 (the cache breakpoint on an Import request) and 3.2.
5. Import API: 4.1 needs 1.1 and 3.3.
6. Import in the editor:
   - 5.2 needs 5.1.
   - 5.3 needs 8.6 (the `context-too-large` code).
   - 5.4 needs 5.2.
   - 5.5 needs 5.3 and 5.4.
   - 5.6 needs 5.4.
   - 5.7 needs 5.4.
   - 5.8 needs 4.1, 5.5, 5.6 and 5.7.
7. Chat task:
   - 6.2 needs 2.2.
   - 6.5 needs 2.3 (the prior-message type).
   - 6.6 needs 2.3, 2.5, 6.1 and 6.2.
   - 6.7 needs 2.3 and 2.5.
   - 6.8 needs 2.4 (the mock's usage and activity), 6.6 and 6.7.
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
    - 9.1 needs 1.1, 6.3, 6.4 and 6.8.
    - 9.2 needs 6.5, 7.3, 8.1 and 9.1.
    - 9.3 needs 8.1, 8.2, 8.6 and 9.2.
11. Chat in the editor:
    - 10.1 needs 7.2.
    - 10.2 needs 5.1.
    - 10.3 needs 8.6 (the two stream codes) and 10.2 (the `not-found` code).
    - 10.4 needs 5.4 (the lock against Import), 5.6 (the form during a chat session), 7.2 (the entry type) and 10.2.
    - 10.5 needs 10.3 and 10.4.
    - 10.6 needs 10.1 and 10.4.
    - 10.8 needs 7.4, 10.5, 10.6 and 10.7.
    - 10.9 needs 7.4, 9.2 and 10.8.
    - 10.10 needs 10.8.
    - 10.11 needs 10.8.
12. Live:
    - 11.1 needs 5.8, 10.9 and 12.1.
    - 11.2 needs every task except 12.2.
13. 12.2 needs 11.2.

## 1. Remove the daily quota

- [x] 1.1 Stop counting on the AI routes (design D2, D10).
  - `admitAiRequest` loses its quota step and no longer needs a mode for counting. `POST /api/ai/generate` and `POST /api/ai/grow` never answer 429.
  - Remove the 429 `quota-exceeded` responses of both paths from `schemas/openapi.yaml` and regenerate the contract snapshot, reviewing the hunk.
  - Remove the 429 case from `smoke/api.hurl`.
  - Docs:
    - TECH §8: the quota bullet is replaced by the provider-side spending cap precondition; the generate and grow bullets drop the quota; the two precondition bullets that say 每日配额 (SSRF protection, decision 0044; the user-endpoint response bound, decision 0046) name the spending cap instead.
    - CONTEXT Core Invariants: the `AI_DAILY_QUOTA` invariant goes; the two invariants that end "alongside daily quota" and "SSRF protection and daily quota" name the spending cap instead.
    - README Known Limitations: the two quota entries go.
  - Verify (unit): the admission-order test in `src/app/server/ai-route.test.ts` proves 415, 401, 413, 400 and 503 in order and that no ledger is called; each route test proves a platform-source request streams with no count.
  - Verify (contract, smoke): `pnpm test:contract` passes with the reviewed snapshot; `pnpm dev:bg && pnpm smoke` passes with two consecutive platform generations by one user.
  - Verify (docs): `pnpm docs:check` passes; `grep -n "每日配额\|AI_DAILY_QUOTA\|quota-exceeded\|daily quota" docs/TECH.md README.md CONTEXT.md` finds only the TECH §9 M4 milestone row, which stays as history (12.2), and the CONTEXT `account` row, which 1.3 owns.
- [x] 1.2 Drop the quota from the editor client.
  - Remove the `quota-exceeded` error code from the map-side AI error, the HTTP 429 mapping in `HttpAiSource`, and the quota notices of Generate and Grow.
  - An unexpected 429 now maps like any other non-200 status.
  - The notice requirements are renamed by this change (`topic-generation` "Generation failure notices use fixed texts", `node-grow` "Grow failure notices use fixed texts"); update the code comments and test titles that cite the old names.
  - Verify (unit): the `HttpAiSource` status-mapping tests; the Generate and Grow notice tables have no quota entry; `grep -rn "quota-exceeded\|QUOTA_EXCEEDED\|Quota exceeded" src/contexts/map src/components` finds nothing. The browser-storage `QuotaExceededError` cases in the autosave code and tests are unrelated and stay.
- [x] 1.3 Delete the ledger.
  - Delete the `ConsumeAiQuota` port, `PostgresAiQuotaStore`, their wiring in `account-services`, the quota mocks left in the route tests, and `AI_DAILY_QUOTA` in `src/shared/env.ts` and `.env.example`.
  - Add `db/migrations/0004_drop_ai_usage.sql`, which drops `ai_usage`.
  - Replace `tests/integration/ai-daily-quota-schema.test.ts` with one assertion that the table is absent after migrating.
  - Docs: TECH §3 (the `ai_usage` row and its mention in the RLS paragraph go); CONTEXT (the `account` row drops "daily quota ledger"); AGENTS (the `account` row drops "quota ledger"; the Critical Paths row drops "quota logic"); `docs/engineering/architecture-discipline.md` (the `ai` row drops "quota").
  - Verify (integration): after `pnpm db:migrate` on a fresh database and on one that had `ai_usage`, the table does not exist; the migration atomicity suite still passes.
  - Verify (unit): `src/shared/env.test.ts` has no quota case; `grep -rn "AI_DAILY_QUOTA\|AiQuota\|ai-quota\|consumeQuota\|quotaStore\|QuotaFailure\|quota-exceeded\|ai\.quota\.failed" src/app src/contexts/account src/shared .env.example` finds nothing. The pattern names the ledger's identifiers only, so a later route test may still say that a route has no quota. The scope leaves out `src/contexts/map` and `src/components`, which 1.2 owns, and `db/`, where migration 0003 stays as history.
  - Verify (docs): `grep -n "daily quota\|quota ledger\|quota logic\|router, quota" CONTEXT.md AGENTS.md docs/engineering/architecture-discipline.md` finds nothing; `pnpm test:guardrails`, `pnpm docs:check` and `pnpm exec knip` pass.
- [x] 1.4 Remove `AI_DAILY_QUOTA` from scripts and workflows.
  - Delete its mentions in `scripts/dev-bg.sh`, `scripts/test-guardrails.sh` and `.github/workflows/ci.yml`.
  - Verify: `grep -rn "AI_DAILY_QUOTA" scripts/ .github/ package.json` finds nothing; `pnpm test:guardrails` passes; `pnpm dev:bg && pnpm smoke` passes.

Suggested fixture level: expanded - 1.1 changes the shared admission path of two public routes, 1.3 drops a table and edits `account`, and 1.4 edits gate-integrity files.
Minimal mergeable slice: 1.1 - once admission stops calling the ledger, the routes are green with the ledger still present; 1.2, 1.3 and 1.4 each delete a part that nothing reaches any more.

## 2. Event port (ai)

- [x] 2.1 Replace `streamOps` with `streamEvents` (design D3).
  - Add `AiEvent` to `ai/application`. Every adapter and the mock wrap each op as an `op` event. `generate()` and the route stream consume events; `streamTreeOps` becomes `streamAiEvents` with unchanged frames.
  - Route every adapter-test call through the existing helper in `tests/support/provider-transport.ts`, so the swap edits the helper and not each call site.
  - Docs: TECH §5.1 (the port signature); decision 0002's Consequences cross-link to the new chat decision; the AGENTS Observability span-name example, where `ai.streamOps` becomes `ai.streamEvents`. No span exists in `src` to rename: both adapters defer spans.
  - Verify (unit): the shared provider contract tests pass unchanged in behaviour for Generate and every Grow action on all three providers; both route tests pass with unchanged frames.
  - Verify (docs): `grep -rn "streamOps" src AGENTS.md docs/TECH.md` finds nothing; `pnpm test:guardrails` and `pnpm docs:check` pass.
- [x] 2.2 Let a task carry several tools.
  - `AiTask.tools` replaces `tool`. A turn item carries the tool name, and `OpAssembler.assemble` receives `{ name, input }`. A call to a tool the task did not offer is a `ProviderOutputError`.
  - Adapters send every tool of the task, and send none for an empty list.
  - Generate and each Grow action pass their one tool; their assemblers ignore the name after checking it.
  - Docs: TECH §5.1 (task fields), §5.2 and §5.3 (tools come from the task's list).
  - Verify (unit): contract tests for a two-tool task on each adapter (both definitions on the wire; calls arrive with their names in order), a zero-tool task, and an unoffered tool name rejected; Generate and Grow behaviour unchanged.
- [x] 2.3 Add reply text and prior messages.
  - `AiTask.text` is `'none'`, `'stream'` or `'collect'`, and `AiTask.messages` holds the prior messages. With `stream` or `collect`, each adapter forwards text deltas as `text` events in arrival order relative to ops; with `none` it discards them as today. Prior messages are sent before the task's user message. Generate and Grow tasks set `none`.
  - `runTurnLoop` accepts an attempt with text and no accepted call for a text task only.
  - `generate()` retries only while no `op` and no `text` event was emitted. For a `collect` task it holds the attempt's text and yields it only when the attempt has ended normally, so a failed attempt has emitted nothing and its partial text is dropped.
  - Docs:
    - TECH §5.1 (retry rule), §5.2 and §5.3 (text handling).
    - "emits TreeOps only" becomes "emits TreeOps and reply text" in its three rule sources: the AGENTS Module Boundaries `ai` row, the CONTEXT `ai` row, and the `ai` row of `docs/engineering/architecture-discipline.md`.
  - Verify (unit):
    - per adapter, text deltas forwarded for a text task and absent for Generate; prior messages on the wire in order; a text-only attempt accepted for a text task and rejected for Generate;
    - for a `stream` task, a transport error after one text delta is not retried, and a transport error before any event is retried once;
    - for a `collect` task with a scripted provider: a first attempt that emits text and then fails is retried once and the caller receives only the second attempt's text; two such failures end with `provider-error` after exactly two requests and no text; a refusal ends after one request.
  - Verify (docs): `grep -n "emits TreeOps only" AGENTS.md CONTEXT.md docs/engineering/architecture-discipline.md` finds nothing; `pnpm test:guardrails` and `pnpm docs:check` pass.
- [x] 2.4 Report usage and activity.
  - Each adapter emits `usage` once per model turn with the input token count, cached input included, when the provider reports one, and `activity` for every chunk received, before any buffering.
  - The mock emits a fixed `usage` and an `activity` before each op and each text delta it yields.
  - `generate()` passes `usage` to its caller and consumes `activity`. The route stream frames neither.
  - Docs: TECH §5.2 and §5.3.
  - Verify (unit): per adapter, usage from a fixture that reports it and none from one that does not; activity observed while the OpenAI-compatible adapter is still buffering a turn; a first attempt that emitted only `usage` and `activity` is still retried; no `usage` or `activity` frame from either route.
- [x] 2.5 Add the per-task limit.
  - `AiTask.limit` is `total` or `idle`, both using the existing 120 s constant. `generate()` restarts the idle timer on every event from the adapter. Generate and Grow tasks set `total`.
  - Docs: TECH §5.1 (生成总时限 becomes the two limits); decision 0045 cross-link.
  - Verify (unit, fake timers): a `total` task times out at 120 s despite steady activity; an `idle` task survives 10 minutes of steady activity and times out 120 s after the last event; the retry shares the `total` timer as today; a first attempt that reaches either limit is not retried; both end with `timeout`.
- [x] 2.6 Put a cache breakpoint on the first user message in the Anthropic adapter.
  - Read the SDK's prompt-caching reference before writing the request shape.
  - Docs: TECH §5.2.
  - Verify (unit): the request fixture for a two-turn task carries the breakpoint on the first user message in both turns and keeps the system breakpoint.

- [x] 2.7 Stop reading a failed OpenAI-compatible turn (#599, a follow-up found in the 2.4 review).
  - `streamTurn` aborts its request and leaves the stream loop at the first `error` or `abort` part. It does this with its own turn `AbortController`, combined with the caller's signal through `AbortSignal.any`. Platform and user endpoints both take this path.
  - The verdict is unchanged: the fixed `ProviderTransportError` (`OpenAI-compatible request failed`), with no op and no cause. The final step is still read only after a tool-use verdict.
  - No part after the first `error` or `abort` part is yielded. So a turn that fails before any text is now retried under the existing pre-first-op rule, and a failed Chat turn whose usage trailer followed the error stores no input tokens. The 120 s limits are unchanged.
  - Docs: TECH §5.3 — the request signal, whole-turn buffering and judging at the end change to "the first `error` or `abort` part aborts the turn's request and stops reading"; source comments to match.
  - Verify (unit, red first; new sibling `openai-compatible-failure.test.ts`, reusing the pull and cancel spies of `tests/support/provider-transport.ts`):
    - for both a user endpoint and the platform path: a 2xx body of one valid head frame plus about 2,000 one-frame `data:{}` chunks is pulled at most a small constant number of times (measured, with at least 5× headroom). The request signal is aborted, the body is cancelled, one request is sent, the turn fails with the fixed error, and no `unhandledRejection` follows;
    - an invalid frame followed by a text delta and a usage trailer yields neither;
    - through `generate()`, an all-invalid response is requested twice and ends with `provider-error`, and both bodies are cancelled;
    - the request signal has no `abort` listeners after the turn;
    - a caller abort still stops the turn as today, and the adapter file stays at ≥90% coverage.
  - Evidence (PR): the retained heap of an 8 MiB all-invalid response through the adapter (`userEndpoint: true`), before and after, measured with a scratch script outside the repo.
- [x] 2.8 Count OpenAI-compatible activity at the transport (#598, a follow-up found in the 2.4 review).
  - Each turn builds its chat model with a counting fetch, wrapped outside the user transport, that sees every response-body chunk before the SDK parses it. The provider instance is shared across requests, so the count is per turn. `streamTurn` yields one `activity` per counted chunk as it arrives, also while the SDK yields no part, and no longer asks the SDK for raw chunks, so the SDK's replay buffer holds no part per chunk. Platform and user endpoints both count; the connection probe is unchanged.
  - The loop waits on the SDK's next part and on the next counted chunk together, with at most one reaction attached to each pending `next()`, never one per chunk. Leaving the turn early (the #599 break, a stop through the turn loop's `return()`, a caller abort) returns the SDK iterator, handles any pending `next()` and aborts the turn's request.
  - The granularity of `activity` becomes the network chunk instead of the SSE frame (owner decision on #598, 2026-12-11). It is still emitted before any buffering, and the 120 s idle limit is unchanged.
  - Docs: TECH §5.3 (the buffering bullet's `rawChunks` sentence) and source comments.
  - Verify (unit, red first):
    - A shared fixture helper serves one frame per body chunk. The activity counts in `openai-compatible.test.ts` ("one activity per data chunk", the two usage tests, the buffering test) and `openai-compatible-failure.test.ts` use it, so "Activity precedes buffered ops" still runs against five real chunks.
    - The three byte-bounded scenarios on this task: chunks with no part, with the body held open; two frames in one chunk and one frame split across two chunks; replayed part counts equal for N = 0 and N = 2,000.
    - An idle case: chunks with no part 30 s apart over 200 s under the `idle` limit end normally, without `timeout`.
    - A stop through the turn loop and, separately, a caller abort during a stretch of chunks with no part: no `unhandledRejection` after a macrotask, the body is cancelled, and the request signal has no `abort` listener.
    - Both the user-endpoint and platform paths count. The #599 failure tests, the idle tests and the tool-use continuation tests pass. The adapter file stays at ≥90% coverage.
  - Evidence (PR): retained heap through the adapter (`userEndpoint: true`) with a scratch script outside the repo.
    - Input: an 8 MiB 2xx body served one frame per chunk, once of `{"choices":[]}` frames and once of text-delta frames.
    - Sampling: the consumer drains the turn; the body is fully delivered and held open before the finish frame; then `gc()` and `heapUsed`.
    - Runs: on `main` and on the branch, plus the "without raw chunks" baseline built with the same script driving `streamText` directly without `include`.
    - Recorded: the Node version. Target: the branch is at most about 1.5× the baseline for both shapes.

Suggested fixture level: expanded - every task edits `src/contexts/ai/infrastructure/providers/` (Critical Path) and the shared loop that carries Generate and Grow; 2.1 and 2.3 also edit `AGENTS.md`.
Minimal mergeable slice: 2.1 - the rename and wrapping are mechanical and the unchanged contract tests prove it alone. 2.2 to 2.6 each add one port fact on top.

## 3. Import task (ai)

- [x] 3.1 Add the Import tools and assembler (design D5).
  - `AiMode` gains `import`.
  - `set_title` and `add_children` tool definitions and their strict input schemas in `ai/domain`; `IMPORT_CAPS = { depth: 4, perParent: 10, total: 200 }`.
  - The Import assembler reuses the Generate assembler with these caps, counted from the target over new nodes only. It accepts `set_title` once in map scope, rejects it in node scope and on a second call, and never reports `complete`.
  - Verify (unit): caps at each of the three limits; a call under a dropped node dropped silently; `set_title` once, twice, and in node scope; unknown parent and reused temporary id rejected; every created id fresh.
- [x] 3.2 Add the Import instruction, `importTask` and `importRequestSchema`.
  - Map scope: the user message is the pasted text; tools `set_title` and `add_children`. Node scope: the target-form outline followed by the pasted text; tool `add_children`.
  - `text: 'none'`, `limit: 'idle'`, `maxTurns` 8, effort `medium`. The subject is the first line of the text.
  - The schema is strict: non-blank `text`, `scope`, `targetId`, `title`, `roots`; unique ids; target present; map scope requires the first root, childless, with no other root. Validation is iterative, as Grow's is.
  - Docs: TECH §5.5 (Import content rules).
  - Verify (unit): the task fields per scope; the user turn per scope, with the node-scope outline identical to Grow's; the instruction's four constraints; the schema's accept and reject cases, including a 20 000-level valid body.
- [x] 3.3 Run Import tasks through every adapter, and add the mock Import scripts (design D13).
  - The shared provider contract tests gain an Import block: `importTask` in both scopes runs through the Claude and OpenAI-compatible adapters over the wire fixtures of `tests/support/provider-transport.ts`, and through the mock.
  - Mock scripts: the default script sets a title and adds a three-level tree over two turns. `mock:invalid-first` and `mock:refused` behave as for Generate; `mock:error-after-1` emits one op and then a transport error, as for Grow. In node scope no script calls `set_title`.
  - Verify (unit, wire fixtures and mock), by `ai-provider` scenario:
    - "Import discards model text": text beside a valid call yields the op and no `text` event, on each adapter.
    - "Import turn limit", "Import continues past a skeleton" and "Import ends naturally": the real task in the turn loop of each adapter.
    - "Import effort" and "Claude cache breakpoint": the Claude request of an Import attempt, the breakpoint on its second turn.
    - "Steady import outlives 120 seconds" (fake timers): the real Import task under the idle limit.
    - The contract for both scopes: each real adapter sends the Import instruction and only that scope's tools; the pasted text appears only in the user turn; all three providers emit the same ops for the same tool input.
    - A successful Import response from a user endpoint is bounded at 8 MiB.
    - "Import logged without pasted text": the log entry carries `mode: "import"` and no pasted text.
    - Each mock script in both scopes; in node scope the default script emits no `update_node`.

Suggested fixture level: expanded - 3.3 edits `src/contexts/ai/infrastructure/providers/` (Critical Path); 3.2 defines the request schema of a public route; 3.1 validates model output that changes a user's map, which is the guard against instructions hidden in pasted third-party text. 3.1 alone is a pure leaf with no shared entry point and may be set to compact for its own issue.
Minimal mergeable slice: 3.1 - the tools and assembler are pure and unreferenced until 3.2 builds the task.

## 4. Import API (app)

- [x] 4.1 Add `POST /api/ai/import` (design D10).
  - `admitAiRequest` with `importRequestSchema` and the 1 MiB bound, then `streamAiEvents` with the Import task. Frames are `op`, `done` `{}` and `error`.
  - A client abort stops the provider call. Failures log `ai.import.failed` with no pasted text, title or node text.
  - Register the route in `schemas/openapi.yaml` (`ImportRequest`), add its smoke entries (401, 400, 200) and its `constraints.yaml` `verification.key_api_routes` line.
  - Docs: TECH §7 and §8 (the route).
  - Verify (unit): schema, bound, task and stream in the route's own test; abort; the log redaction.
  - Verify (contract, smoke): `pnpm test:contract` with the reviewed snapshot; `pnpm dev:bg && pnpm smoke`; `pnpm test:guardrails` for the `constraints.yaml` line.

Suggested fixture level: expanded - a new public route under `src/app/api/` that accepts third-party text, plus a `constraints.yaml` line.
Minimal mergeable slice: atomic - the route, its contract entry and its smoke entry are one registration (AGENTS "Where new behavior goes"); none is green without the others.

## 5. Import in the editor (map)

- [x] 5.1 Make `AiSource` yield events (design D11).
  - `AiSourceEvent` in `map/domain`; `generate` and `grow` yield `op` events; `HttpAiSource` and `createAiSession` consume them. No behaviour changes.
  - Verify (unit): the existing `HttpAiSource`, Generate and Grow store tests pass with the event shape; a frame of an unknown event type is still `provider-error`.
- [x] 5.2 Add `importText` to `AiSource` and to its HTTP adapter.
  - `AiSource.importText(input, signal)` in `map/domain`. `HttpAiSource` posts to `/api/ai/import` with the Session binding: the pasted text as typed, the scope, the target id, the title, and every node as `{ id, text, children }` only.
  - Status mapping: 413 becomes `too-large`; every other status keeps the existing mapping.
  - Docs: CONTEXT `map` row (the `AiSource` adapter also speaks to `/api/ai/import`); `pnpm docs:check` passes.
  - Verify (unit, fetch faked):
    - the whole request body is strictly equal to the expected one in both scopes, for a map whose nodes carry notes, colours, collapsed flags and a floating-root position; none of those reaches the body;
    - 413 maps to `too-large`; 401, 503 and other statuses map as for Grow;
    - `op`, `done` and `error` frames are parsed, and a stream that ends without a terminal event fails.
- [x] 5.3 Add the import notices.
  - A pure function over the fixed table of `text-import` "Import failure notices use fixed texts": seven codes, the `导入失败：` and `导入中断：` prefixes, the user-source suffix, and the three answers with their own handling.
  - The table's type excludes the codes Import cannot receive that exist when this task lands (`summary-failed`, and `not-found` if 10.2 has landed).
  - Verify (unit): every code with both prefixes; the suffix for `source: "user"`; `ai-unavailable`, `provider-settings-unavailable` and `unauthenticated`.
- [x] 5.4 Add the import session core.
  - The store's `importText` action: map scope needs the single empty root; node scope needs one known node; both refuse during a session or while editing, and a second submit before the first op sends nothing.
  - One History group labelled `import`. Nothing changes before the first op. In map scope, an `update_node` on the primary root renames a map still titled 新导图. In node scope a collapsed target is expanded inside the group, and a menu import on the empty primary root changes neither the root text nor the title.
  - Stop and leaving keep applied ops as one undo step with no notice. Autosave waits for the session to end.
  - Verify (unit, fake `AiSource`): each refusal, including Import refused during Grow and Grow and Generate refused during Import; one undo step restoring the exact map in both scopes, and redo; the rename, the custom-title and the no-title cases; collapsed target; a floating-root target; Stop before and after the first op; a stream that completes without ops; no autosave during the session.
- [x] 5.5 Add the import failure paths.
  - A stream error, a network failure, an error answer or a stream without a terminal event shows the notice from 5.3 and unlocks editing. Applied ops stay as one undo step; with none applied, the map, title, collapsed state and undo history are unchanged.
  - `ai-unavailable` sets the visit-wide flag that disables the AI entries. A reducer rejection rolls the group back, restores the title and aborts the request.
  - Verify (unit, fake `AiSource`): every code before and after the first op; `source: "user"`; `ai-unavailable`, `provider-settings-unavailable` and `unauthenticated`; a collapsed target untouched on an early failure; reducer rejection with and without a rename.
- [x] 5.6 Add the 粘贴文本 mode to the empty-canvas form (design D12).
  - `TopicForm` gains the two modes, a textarea and 导入, disabled while the text is blank. The display condition is unchanged. While any AI session runs, the inputs are read-only and neither Generate nor 导入 is offered.
  - Add a `New map` case to `e2e/topic-generation.spec.ts`: the form opens in 主题 and can be switched to 粘贴文本.
  - Docs: README Known Limitations; one changeset.
  - Verify (unit, jsdom): mode switch, blank text, submit calls the store with map scope, a running session, `ai-unavailable` state.
  - Verify (e2e): `pnpm verify-ui "topic-generation New map"` with a screenshot of the 粘贴文本 mode in `.run/ui-evidence/` and zero console errors.
- [x] 5.7 Add 导入文本… to the node menu, with its dialog.
  - A tenth menu item under the `AI 生长` enablement rule; `ImportDialog` with a textarea, 导入 and 取消; submit calls the store with node scope for the right-clicked node.
  - Update `menu.test.ts` and `e2e/context-menu.spec.ts` to ten items; keep the menu inside the 640×480 viewport case.
  - Docs: one changeset.
  - Verify (unit): enablement for one node, several nodes, a running session and `ai-unavailable`; dialog submit and cancel.
  - Verify (e2e): `pnpm verify-ui "Menu on the primary root"` with a screenshot and zero console errors.
- [x] 5.8 Add the mock e2e import walk.
  - Empty canvas: paste, import, the title and tree appear, one undo restores the empty map, the reopened map shows the saved tree.
  - Node menu: import under a node with existing children; the old children stay first.
  - Stop mid-import keeps the partial tree.
  - Verify (e2e): `pnpm verify-ui "text-import"` while iterating, then the complete `pnpm e2e` once; screenshots in `.run/ui-evidence/`; zero console errors.

Suggested fixture level: expanded - 5.1 rewires the event shape under both existing sessions, and 5.4 and 5.5 add a session whose undo and rollback must restore the map exactly.
Minimal mergeable slice: 5.1 - the event shape is mechanical and green alone. 5.2 and 5.3 are a client adapter and a pure function, each green against fakes; 5.4 and 5.5 build the session; 5.6 and 5.7 are independent entries; 5.8 needs the route.

## 6. Chat task (ai)

- [x] 6.1 Add the addressable form to `renderOutline` (design D4).
  - `renderOutline(title, roots, options)`: the target form is today's output byte for byte; the addressable form gives every node `[nN]` in pre-order with `<<COLOR>>`, `<<NOTE>>`, `<<HIDDEN NOTE>>` and `<<SELECTED>>` markers and its own legend.
  - `hideNotes` keeps notes on selected nodes only and returns the set of nodes whose note was hidden.
  - Docs: TECH §5.4 (the addressable outline).
  - Verify (unit): Grow's outline snapshot unchanged; aliases in pre-order across the primary and floating trees; a note containing newlines, `<`, `>` and `[`; `hideNotes` with and without a selection; a 20 000-level forest renders iteratively.
- [x] 6.2 Add the Chat tools and assembler (design D6).
  - The four tool definitions and strict input schemas in `ai/domain`.
  - The assembler resolves `[nN]` aliases and temporary ids, emits `add_children`, `update_node`, `delete_node` and `move_node`, and keeps a shadow forest.
  - It rejects: an unknown or deleted reference, a descendant of a deleted node, a duplicate temporary id (including one equal to an alias), an `index` beyond the destination's child count, deleting or moving the primary root, a move under the node itself or a descendant, a note change on a hidden note, an unknown colour token, and an `update_node` with no field.
  - Verify (unit): one case per emitted op kind, including a reorder within one parent and a reference to a node created earlier in the attempt; one case per rejection; every emitted op accepted by the map reducer against the same forest.
- [x] 6.3 Add `chatRequestSchema`.
  - Strict: `mapId`, non-blank `message`, `title`, `roots` with optional `note` and `color`, `selectedIds` each present; unique ids; iterative validation. It needs no port change.
  - Verify (unit): every accept and reject case of `ai-chat-api` "Chat request body is validated before streaming", including a `collapsed` or `position` field and a 20 000-level valid body.
- [x] 6.4 Add `countChanges`.
  - `countChanges(ops)` returns `{ added, updated, deleted, moved }`, counting every node an `add_children` op creates. It is a pure function over TreeOps.
  - Verify (unit): each op kind; two `add_children` ops; a `delete_node` of a node with descendants counted once; no ops.
- [x] 6.5 Add `renderHistory`.
  - `renderHistory(turns)` yields, for each turn, a user message with its user text and an assistant message of the reply text plus a bracketed count line, so roles always alternate. It never emits tool calls or aliases, and it takes only the turns after the latest summary.
  - Docs: TECH §5.4 (history).
  - Verify (unit): with and without a summary before the turns; `stopped` and `failed` turns; an empty reply text; six alternating messages for three turns.
- [x] 6.6 Add the Chat instruction and `chatTask`.
  - `AiMode` gains `chat`. The user message is the summary when one exists, then the addressable outline, then the message. Prior messages and the hide-notes flag are inputs.
  - `text: 'stream'`, `limit: 'idle'`, `maxTurns` 8, effort `medium`. The subject is the message.
  - Docs: TECH §5.5 (Chat content rules).
  - Verify (unit): task fields; the user turn with and without a summary and with hidden notes; the instruction's five constraints.
- [x] 6.7 Add the Summary task (design D8).
  - `AiMode` gains `summary`. `summaryTask(previousSummary, turns)` has no tools, `text: 'collect'`, `limit: 'idle'`, one turn, effort `low`, and a fixed instruction.
  - Verify (unit): the task fields; the input text with and without a previous summary; the instruction content.
- [x] 6.8 Run Chat and Summary tasks through every adapter, and add their mock scripts (design D13).
  - The shared provider contract tests gain a Chat block and a Summary block: both tasks run through the Claude and OpenAI-compatible adapters over wire fixtures, and through the mock.
  - Mock Chat: the default script, `mock:text-only`, `mock:edit-all`, `mock:invalid-first`, `mock:refused` and `mock:error-after-1`.
  - Mock Summary: a fixed text; every attempt fails before any text when a covered turn carries `mock:summary-fails`, and fails after one text delta when it carries `mock:summary-fails-late`.
  - Verify (unit, wire fixtures and mock), by `ai-provider` scenario:
    - "Same Chat contract for every adapter" and "Same Chat instruction for real adapters": a turn of reply text and a call to each of the four tools gives the same `text` and `op` events on all three; both real adapters send the same instruction and four tool schemas, with the outline and message only in the user turn.
    - "Text keeps arrival order", "Prior messages precede the user turn", "Call to an unoffered tool", "Text-only chat attempt accepted", "Empty chat attempt is invalid output" and "No retry after reply text", each with the real Chat task.
    - "Chat turn limit" and "Chat effort".
    - "Idle provider times out" and "Buffered turn restarts the idle limit" (fake timers) with the real Chat task.
    - "Chat response bounded": a user endpoint's successful Chat response is bounded at 8 MiB.
    - "Chat logged without content": `mode: "chat"`, and none of the message, a note, a prior reply or the new reply in any log entry. A Summary request logs `mode: "summary"` without the turns.
    - "Summary sends no tools", "Summary is one turn" and "Summary effort".
    - "Summary retried after partial text", "Summary fails after text on both attempts", "Summary refusal is not retried" and "Timeout is not retried", each with the real Summary task and a scripted transport.
    - Each mock script through `createMockProvider` and its task; `mock:edit-all` yields ops the reducer accepts; both Summary failure subjects end with `provider-error` after exactly two requests.

Suggested fixture level: expanded - 6.2 is the only guard between model output and destructive ops on a user's map, 6.1 changes the renderer Grow depends on, and 6.8 edits `src/contexts/ai/infrastructure/providers/` (Critical Path). 6.3, 6.4 and 6.5 are pure leaves.
Minimal mergeable slice: 6.1 - the renderer change is pure and Grow's snapshot proves it alone. 6.3, 6.4 and 6.5 are pure functions that merge alone; 6.2 and 6.7 are independent additions; 6.6 joins 6.1 and 6.2; 6.8 follows.

## 7. Chat history

- [x] 7.1 Add migration `0005_chat_turns.sql` (design D7).
  - The table, its foreign key to `maps (owner_id, id)` with cascade, the `kind` and `status` checks, forced RLS with the owner policy, grants `select, insert, delete`, and the `(owner_id, map_id, id)` index.
  - Docs: TECH §3; `docs/engineering/database.md`.
  - Verify (integration): schema; a second user sees and can write nothing; deleting a map deletes its rows; an `update` is refused for the app role; a row with an unknown kind or status is refused; migration atomicity.
- [x] 7.2 Add the chat entry types and the `ChatHistory` port in `map/domain`.
  - `ChatEntry` (turn or summary marker), `ChatChanges`, the turn status union, and the port with `list(mapId)` and `clear(mapId)`.
  - Docs: glossary (**ChatTurn**); CONTEXT `map` row (the `ChatHistory` port joins what `map` owns, and **ChatTurn** joins its key terms); `pnpm docs:check` passes.
  - Verify (unit): the entry parser accepts both kinds and rejects an unknown kind or status.
- [x] 7.3 Add the Postgres chat history store.
  - `PostgresChatHistoryStore.forUser(userId)` in `account/infrastructure`: `append` (turn or summary), `list` (panel view), `modelView` (latest summary text plus later turns, with the calibration pair of the latest turn that has one) and `clear`. Every call sets the transaction-local identity first.
  - Re-export through `account/acl/map.ts`; wire in `account-services`.
  - Docs: the CONTEXT `account` row and the AGENTS Module Boundaries `account` row gain chat history persistence.
  - Verify (unit, mocked `sql`): statement order and branches, per-file coverage.
  - Verify (integration): append then list; the model view before and after a summary row; clear; isolation between two users.
  - Verify (docs): `pnpm test:guardrails` and `pnpm docs:check` pass.
- [x] 7.4 Add `GET` and `DELETE /api/maps/{id}/chat`.
  - `GET` checks 401, then 404, and answers `{ entries }` oldest first, never with summary text or the calibration numbers.
  - `DELETE` checks 401, then 415 for a content type other than `application/json`, then 404, in the order of `chat-history` "History clear route", which is the order of `DELETE /api/maps/{id}`. It answers 204, also when the history is empty.
  - Both check the Session binding with the session and answer 404 `not-found` for a map the user does not own.
  - Register both in `schemas/openapi.yaml`, including the 415 answer of `DELETE`, with smoke entries and the `constraints.yaml` key-route line.
  - Docs: TECH §7 and §8.
  - Verify (unit): auth, binding mismatch, 404, shapes, empty clear; a form-encoded clear answers 415 and deletes nothing; a signed-out form-encoded clear answers 401; a form-encoded clear of a map not owned answers 415.
  - Verify (contract, smoke): `pnpm test:contract`; `pnpm dev:bg && pnpm smoke`; `pnpm test:guardrails`.

Suggested fixture level: expanded - a new table of user content under RLS, an `account` store and two public routes.
Minimal mergeable slice: 7.2 - the types and port are pure and merge alone. 7.1 is an additive migration that also merges alone; 7.3 joins them; 7.4 exposes the store.

## 8. Context budget

- [x] 8.1 Add the budget functions in `ai/application` (design D8).
  - `estimateTokens(text)`, `calibration(pair)` with the 0.25–4 clamp and ratio 1 without a pair, and `fits(text, ratio, contextTokens)` at 80%.
  - Docs: TECH §5.4 (the context budget).
  - Verify (unit): ASCII, CJK, mixed text and a surrogate pair; the clamp at both ends; the boundary at exactly 80%.
- [x] 8.2 Add `AI_CONTEXT_TOKENS` and carry `contextTokens` on the resolved service.
  - A positive integer in `src/shared/env.ts`, default 500 000, in `.env.example`. The platform and mock services carry it; a user service carries 500 000 until 8.4.
  - Docs: TECH §5.1 (配置来源).
  - Verify (unit): env accept, default and reject cases; the resolved value for each source.
- [x] 8.3 Add migration `0006_user_provider_context_tokens.sql` and store the column.
  - `context_tokens integer` with a check of 1 000 to 10 000 000.
  - The stored settings type and the Postgres provider settings store read and write the optional value; it is absent for every row until 8.4.
  - The input schema, the settings view and the routes do not change in this task, so no published contract changes.
  - Docs: TECH §3; `docs/engineering/database.md`.
  - Verify (integration): the column and its check at both bounds; existing rows read as absent.
  - Verify (unit): the store's statements with and without a value; `pnpm test:contract` passes with an unchanged snapshot.
- [x] 8.4 Accept, return and use the setting on the provider settings routes.
  - The provider settings input schema gains the optional, nullable `contextTokens`, an integer from 1 000 to 10 000 000. `PUT /api/settings/provider` and `POST /api/settings/provider/test` share this schema, so both request bodies accept the field; any other value is 400 `invalid-input`.
  - The settings view gains `contextTokens` as an integer or `null`, so `GET` and a successful `PUT` return it. Saving without the field clears the stored value.
  - The user service resolves to the stored value or 500 000.
  - Update `schemas/openapi.yaml` for the `PUT` and `POST /test` request bodies and the view, and update the smoke entries.
  - Docs: TECH §8.
  - Verify (unit): schema bounds and integer rule; route tests for save, read, clear and the bounds on `PUT`, and for the field on `POST /test`; the view with and without a value; the resolved service value.
  - Verify (contract, smoke): `pnpm test:contract` with the reviewed snapshot (`provider-settings` "Context length in the published contract"); `pnpm dev:bg && pnpm smoke`.
- [x] 8.5 Add the 上下文长度 field to the settings page.
  - An optional numeric field with help text that asks for the model's real limit and states the default.
  - Docs: one changeset.
  - Verify (unit, jsdom): empty, valid and invalid input; the saved value shown on reload.
  - Verify (e2e): `pnpm verify-ui "settings"` with a screenshot and zero console errors.
- [x] 8.6 Teach the client the two new stream error codes.
  - The map-side AI error union and the `HttpAiSource` error-frame schema accept `context-too-large` and `summary-failed`.
  - The Generate and Grow notice tables exclude both codes by type, since neither mode can receive them; their texts do not change. This task adds no notice text: Import's is 5.3's and Chat's are 10.3's.
  - Verify (unit): both frames map to their codes instead of `provider-error` on every `AiSource` method; the Generate and Grow notice tests pass unchanged; `pnpm typecheck` passes.
- [x] 8.7 Check the fit in the import route.
  - Before the provider call, the stream checks the Import request with ratio 1 against the service's `contextTokens` and sends `error` `context-too-large` when it does not fit.
  - Add the error code to the route's contract.
  - Verify (unit): a request that fits streams; one that does not sends the error frame and calls no provider; a request exactly at the bound is sent whatever the map's chat calibration.
  - Verify (contract): `pnpm test:contract`.

Suggested fixture level: expanded - `account`, a migration, a public settings route and the rule that decides whether a paid provider call happens.
Minimal mergeable slice: 8.1 - the three functions are pure and merge alone. 8.2, 8.3 and 8.6 are independent of each other, and 8.3 changes no published contract; 8.4 changes the contract of three settings routes together with their OpenAPI and smoke entries; 8.5 and 8.7 consume them.

## 9. Chat API (app)

- [x] 9.1 Add `POST /api/ai/chat` (design D10).
  - `admitAiRequest` with `chatRequestSchema` and the 1 MiB bound, with a 404 `not-found` check for the map row between the schema and provider resolution.
  - The stream runs the Chat task with no prior messages and frames `op`, `text` `{ delta }`, `done` `{ changes }` from `countChanges`, and `error`. Nothing is stored yet.
  - A client abort stops the provider call. Failures before the stream log `ai.chat.failed` with no message, reply, title, node text or note.
  - Register the route in `schemas/openapi.yaml` (`ChatRequest`), with smoke entries (401, 400, 404, 200) and the `constraints.yaml` key-route line.
  - Docs: TECH §5.6, §7 and §8.
  - Verify (unit): the 404 position in the check order; frames for the default, `mock:text-only` and `mock:edit-all` scripts; abort; log redaction.
  - Verify (contract, smoke): `pnpm test:contract`; `pnpm dev:bg && pnpm smoke`; `pnpm test:guardrails`.
- [x] 9.2 Read the stored history before the stream, and store the turn (design D7, D10).
  - After provider resolution and before the stream opens, the route reads the store's model view and calibration pair once. A failed read answers 500 `internal` with one `ai.chat.failed` entry and calls no provider.
  - The task's prior messages come from that model view through `renderHistory`.
  - When the stream ends the route appends a `turn` row: `completed` on a normal end; `stopped` on client abort and `failed` on failure, each only if a `text` or `op` event had been sent; nothing otherwise. The row carries the texts, `countChanges` of the sent ops, the request's estimate and the first reported input tokens.
  - Verify (unit): each of the five outcomes; the second request of a map carries the first turn as prior messages; the row exists before the `done` or `error` frame is sent; a storing failure is logged without content and the terminal frame is still sent; a failed history read answers 500 as JSON, after a 503 would have answered; the 503 cases read no history.
- [x] 9.3 Run the fit procedure in the chat stream (design D8).
  - The five steps of `ai-context-budget` "A chat that does not fit is compacted in a fixed order", in that order: full notes with prior messages; full notes without them, which decides the first summary; hidden notes with the remaining prior messages; hidden notes without them, which refuses with no summary call; then the second place a summary may be asked. One request asks for at most one summary.
  - Summarising follows "A summary request is retried once and fails closed": the Summary task through `generate()` with no retry added by the route; any failure, including a failed `summary` insert, sends `error` `summary-failed` and stores nothing; a failed insert also logs one `warn` entry without content. After a stored summary the request is rebuilt from the text in hand, with no second history read.
  - The ratio comes from `calibration` over the pair read in 9.2.
  - Add both error codes to the route's contract.
  - Verify (unit, small `contextTokens`), fit order:
    - fits at once;
    - fits after a summary, with the summary row stored and later requests using it;
    - a map that fits only with hidden notes and has stored turns: three requests in a row make no summary call;
    - a summary after hiding notes, when hidden notes fit only without the turns;
    - a map too large even with hidden notes and no prior messages, with stored turns: `context-too-large`, zero provider calls, nothing stored;
    - a summary kept when the rebuilt request is still refused;
    - fits only with hidden notes and no stored turns, and a note edit on a hidden note then fails the attempt;
    - a provider that reports no usage uses ratio 1.
  - Verify (unit), summary outcomes:
    - the first call fails before any text and the second succeeds;
    - the first call fails after partial text and the second succeeds (scripted provider): two calls, and the stored summary holds none of the partial text;
    - two failures with `mock:summary-fails` and with `mock:summary-fails-late`: two calls each, `summary-failed`;
    - a refusal: one call, `summary-failed`;
    - the idle limit (fake timers): one call, `summary-failed`;
    - the `summary` insert fails: `summary-failed`, one `warn` entry without content, no chat call, no turn;
    - a client abort during the summary stores nothing;
    - one history read per request, also when a summary is stored.
  - Verify (contract): `pnpm test:contract`.

Suggested fixture level: expanded - a public route that streams model text, writes user content to the database and can call the provider twice.
Minimal mergeable slice: 9.1 - the route with its contract and smoke entries streams a turn without storage and is green alone. 9.2 adds the history read and storage; 9.3 adds the fit procedure.

## 10. Chat in the editor

- [x] 10.1 Add the HTTP `ChatHistory` adapter in `map/infrastructure`.
  - `list` and `clear` over the two routes, with the Session binding header and the existing status mapping for 401 and 404. `clear` sends `DELETE` with `Content-Type: application/json`, as the map delete request does; without it the route answers 415.
  - Docs: CONTEXT `map` row (the `ChatHistory` browser adapter over `/api/maps/{id}/chat`); `pnpm docs:check` passes.
  - Verify (unit, fetch faked): request shapes, including the content type and binding header of `clear`; parsing of both entry kinds; each status.
- [x] 10.2 Add `chat` to `AiSource` and to its HTTP adapter.
  - `AiSource.chat(input, signal)` in `map/domain`. `HttpAiSource` posts to `/api/ai/chat` with the Session binding: the map id, the message, the title, every node as `{ id, text, note?, color?, children }`, and the selected ids. It parses `text` frames into `text` events and the `done` payload into a `changes` event.
  - Status mapping for the chat request: 404 becomes `not-found` and 413 becomes `too-large`; every other status keeps the existing mapping. The map-side AI error union gains `not-found`, excluded by type from every notice table that exists when this task lands and whose mode cannot receive it (Generate, Grow, and Import if 5.3 has landed).
  - Docs: CONTEXT `map` row (the `AiSource` adapter also speaks to `/api/ai/chat` and consumes reply text besides TreeOps); `pnpm docs:check` passes.
  - Verify (unit, fetch faked):
    - the whole request body is strictly equal to the expected one for a map with a note, a colour, two selected nodes, a collapsed node and a floating-root position; no collapsed flag or position reaches the body;
    - `text`, `op`, `done` with `changes`, and `error` frames in order; a `done` without valid `changes` fails;
    - 404 maps to `not-found` and 413 to `too-large`; 401 and 503 map as for Grow.
- [x] 10.3 Add the chat notices.
  - A pure function over the fixed table of `chat-panel` "Chat notices use fixed texts": nine codes, including `context-too-large`, `summary-failed`, `too-large` and `not-found`; the `对话失败：` and `对话中断：` prefixes; the user-source suffix; and the three answers with their own handling.
  - Verify (unit): every code with both prefixes; the suffix for `source: "user"`; `ai-unavailable`, `provider-settings-unavailable` and `unauthenticated`.
- [x] 10.4 Add the chat session core (design D11).
  - Store state for the panel: open flag, entries, pending turn. The session lives in the store and does not depend on the open flag.
  - The `sendChat` action takes the selection, opens a History group labelled `chat`, applies ops, appends text deltas and, on the changes event, turns the pending turn into an entry. It refuses during a session, while editing and on a blank message.
  - Before an `add_children` or `move_node` op whose destination parent is collapsed, the session dispatches its own expansion of that parent inside the group. Ancestors above it and every other op leave collapse state alone.
  - Stop, from the panel or the header control, and leaving keep applied ops and the partial reply; with nothing received the pending turn goes and the message returns to the input. Autosave waits for the session to end.
  - Verify (unit, fake `AiSource`):
    - one undo step for a turn with edits, and redo; no History entry for a text-only reply; text accumulation order; selection taken at send time;
    - the lock against Generate, Grow and Import in both directions, and the empty-canvas form offering neither Generate nor 导入 during a chat session (`topic-generation` "Chat on an empty map");
    - Stop before and after the first event;
    - toggling the open flag during a session changes neither the session nor the pending turn, and the session flag that shows the header Stop control stays set until the session ends;
    - an add and a move under a collapsed node expand it and one undo collapses it again; a collapsed ancestor stays collapsed; `update_node` and `delete_node` under a collapsed node leave it collapsed; a text-only turn on a collapsed selection expands nothing.
- [x] 10.5 Add the chat failure paths.
  - A failure shows the notice from 10.3 and unlocks editing, whether the panel is open or closed. With text or ops received, the applied ops stay as one undo step and the partial reply is listed as `已中断`; with nothing received the message returns to the input.
  - `ai-unavailable` sets the visit-wide flag. A reducer rejection rolls the turn back, including an expansion made in it, aborts the request and lists the received text as `已停止`.
  - Verify (unit, fake `AiSource`): every code; partial and empty failures; `source: "user"`; the three answers with their own handling; a failure while the open flag is off still sets the notice and lists the turn; rollback after text, an earlier op and an expansion.
- [x] 10.6 Add history loading and clearing.
  - The store loads the history through `ChatHistory` when the panel first opens for a map, keeps it across closing and reopening, forgets it when another map loads, and clears it through the port. Reopening during a session does not read again.
  - Wire the HTTP adapter from 10.1 into the editor store's dependencies.
  - Verify (unit, fake `ChatHistory`): load once per map; load failure and the retry on the next opening; a 401 on load and on clear; clear; a failed clear keeps the list; clear refused during a session.
- [x] 10.7 Add the `Markdown` component and its renderer dependency (design D12).
  - One component for reply text. It interprets no raw HTML, renders images as their alt text and links as their text followed by the URL, and emits no element that loads a remote resource or navigates.
  - The PR carries the dependency justification line.
  - Verify (unit, jsdom): headings, lists, emphasis and code; a `<script>` and an inline event handler rendered as text; an image and a link produce no `img` or `a` element.
  - Verify: `pnpm licenses:check` and `pnpm exec knip` pass.
- [x] 10.8 Add the chat panel and the docked layout.
  - The header 对话 toggle; `ChatPanel` as a docked aside; the canvas container as a row; `NotePanel` unchanged inside the canvas. Closed by default, not persisted.
  - The entry list with the summary divider, the pending turn, the change-count line, `stopped` and `failed` labels, the textarea with 发送, 停止 during a session, 清空对话 with a confirmation, and the `ai-unavailable` state.
  - The header Stop control shows for a chat session as for every AI session, also while the panel is closed.
  - Docs: README Known Limitations; one changeset.
  - Verify (unit, jsdom): toggle; each entry kind; disabled states during any AI session; confirm and cancel of clearing; with the panel closed during a chat session the header Stop control is shown and stops the session; reopening shows the pending turn with its text so far; a turn that completed or failed while the panel was closed is listed on reopening.
  - Verify (e2e): `pnpm verify-ui "chat-panel"` with a screenshot of the open panel beside a note card and zero console errors.
- [x] 10.9 Add the mock e2e chat walk.
  - Send a message with a node selected: the reply streams, a child appears, one undo removes it.
  - Send a message with a collapsed node selected: the node expands with its new child, and one undo collapses it again.
  - `mock:text-only` leaves the map and the undo stack unchanged.
  - `mock:edit-all` applies one op of each kind; the saved map matches.
  - Reload shows the stored turns; 清空对话 empties the panel and the reloaded history.
  - Stop mid-turn shows the turn as stopped after reload.
  - Verify (e2e): `pnpm verify-ui "chat-panel"` while iterating, then the complete `pnpm e2e` once; screenshots in `.run/ui-evidence/`; zero console errors.
- [x] 10.10 Hand focus to the message input when a turn ends in the open panel (#652, a follow-up found in the 10.8 review).
  - A chat session that ends by any path (`done`, 停止, a failure, a rollback, a stream without `changes`) while the panel is open, with focus inside the panel or on no element, focuses the message input; the header Stop control focuses the canvas; every other session end keeps the Generate rule (#343).
  - Verify (unit, jsdom): each end path with the panel open, the rollback included; the header Stop with the panel open and closed; the panel closed with focus on no element; a Grow ending with the panel open focuses the canvas; focus placed elsewhere stays; `TopicForm.test.tsx` and `ImportDialog.test.tsx` focus tests pass unchanged.
  - Verify (e2e): first on `main`, a completed turn with the panel open leaves `对话消息` unfocused (the red run); then with one node selected, after a completed turn the input has focus, Backspace, Enter and Cmd/Ctrl+Enter, then Tab, leave the node count and the AI request log unchanged, and one undo restores the pre-turn roots with Undo then disabled.
- [x] 10.11 Make the chat list follow the newest turn (#653, a follow-up found in the 10.8 review).
  - `EntryList` scrolls to its end on mount, on the `chatHistoryStatus` transition to `loaded` (never on an entry count) and when `chatPending` goes from null to a turn; any other change to the list keeps it at its end only if it was within 4 px of the end before the change. A programmatic scroll marks the list at its end itself, without waiting for a scroll event. The `memo` on `Entry` keeps streaming re-renders to the pending turn.
  - Verify (unit, jsdom): install the `scrollHeight` and `clientHeight` stubs on `HTMLOListElement.prototype` (or through a ref callback) before the panel opens, so the mount-time effect reads them. Cases:
    - mount with history scrolls to the end, and so does a read completing;
    - a send after a scroll up scrolls to the end;
    - growth at the end follows;
    - growth after a scroll up leaves `scrollTop` unchanged, and so does the following `done`;
    - with an empty history, a scroll up during the first turn followed by `done` leaves `scrollTop` unchanged;
    - the threshold: 4 px from the end follows, 5 px does not;
    - the existing render-count test still passes.
  - Verify (e2e), with a history taller than the list made by several mock sends of multi-line messages:
    - At its end means `scrollTop + clientHeight >= scrollHeight - 1`.
    - First on `main`, opening the panel leaves the list away from its end (the red run).
    - Then the list is at its end on opening and after a send.
    - Hold the stream with `relayChat`, then close and reopen the panel during the session; the list is at its end and the pending turn is in view.
    - Screenshots in `.run/ui-evidence/`; zero console errors.

Suggested fixture level: expanded - a session that applies destructive ops from a model under the shared lock, plus rendering of untrusted model text.
Minimal mergeable slice: 10.1 - the adapter is green against fakes alone. 10.2 and 10.3 are a second client adapter and a pure function; 10.7 is independent; 10.4, 10.5 and 10.6 build the session and its history; 10.8 joins them; 10.9 needs the routes.

## 11. Live acceptance

- [x] 11.1 Extend the platform live spec `e2e/ai-live.spec.ts` (design D14).
  - After the generation and 展开, it creates a second map, imports a short fixed text through the empty-canvas form, and sends one chat message that asks for one concrete edit.
  - It asserts at least one imported node, reply text or at least one edit for the chat turn, and no notice. It prints the import and chat timings without thresholds.
  - Implement the live-run decision in every rule source: the four AGENTS places, the CONTEXT forbidden-logic row, `constraints.yaml`, and the spec's header comment and guard message.
  - Verify:
    - (rehearsal) `AI_PROVIDER=mock pnpm e2e:live` passes through the chat turn.
    - The default `pnpm e2e` collects no live spec and reports no skipped test.
    - A grep over `AGENTS.md`, `CONTEXT.md`, `constraints.yaml` and `e2e/` finds no platform run size without "one import + one chat turn", outside the decisions' own history.
    - `pnpm test:guardrails`, `pnpm docs:check` and `pnpm decisions:check` pass.
- [x] 11.2 Owner acceptance gate, not an agent issue. The owner runs `pnpm e2e:live` once per protocol against the platform provider. Each run is one generation, one 展开, one import and one chat turn.
  - Verify: both runs pass; the first-node, completion, 展开, import and chat timings are recorded in the Epic.
  - Done 2026-12-11 (Epic #530 comment): the anthropic run passed, run by an agent on the owner's instruction with the owner's key; the owner waived the openai-compatible run, which had no local configuration and sent no AI request.

Suggested fixture level: expanded - gate integrity (`AGENTS.md`, `constraints.yaml`, the e2e live configuration) and the only path that spends a real key.
Minimal mergeable slice: 11.1 - the spec and rule-source change is proven by the keyless rehearsal. 11.2 is evidence only.

## 12. Decisions and documentation

- [x] 12.1 Add the proposed decision records and the vocabulary (design D15).
  - Records, each in `decisions/proposed/` with the next free number: quota removal (supersedes 0048; cross-links 0044 and 0046); Import mode; Chat mode and the event port (amends 0002 and 0047); context length, compaction and the idle limit (amends 0045); live run size (amends 0039 and 0049). Follow `.claude/skills/decision-record-lifecycle/SKILL.md`, including the supersession search.
  - Glossary: **Import**, **Chat**, **Context length**; **AiMode** lists `import`, `chat` and `summary`; the 折叠 entry drops 并消耗额度, so its last sentence reads 与 `AI 生长 → 展开` 追加新子节点的 Grow 动作不同. CONTEXT closes the import terminology question.
  - PRD 0.7: §4, §5 (the 用量 line goes) and §9 (the 每日配额 entry goes).
  - TECH: §5.4, where the sentence that says the chat mode keeps 最近 10 轮 and that its map context awaits an M5 decision points to the Chat decision instead; §9, the M5 row (分块提炼 goes); §10 (resolved).
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; `grep -n "分块提炼\|最近 10 轮" docs/TECH.md` finds nothing; `grep -n "额度" openspec/glossary.md` finds nothing; content evidence names the supersession-search result and the reciprocal links.
- [x] 12.2 Move the records to `decisions/implemented/` together with the live evidence; move 0048 to its superseded zone.
  - Edit the Purpose lines of the main specs `ai-provider`, `ai-live-acceptance` and `provider-settings`, which a delta cannot change.
  - Before archiving, delete one sentence from the main spec `openspec/specs/ai-daily-quota/spec.md` (line 52 at write time): "Under `AI_PROVIDER=mock`, every request resolves to the platform mock, so it SHALL be counted even when the user has a stored configuration."
    - It sits between two scenarios, outside any requirement. With it in place `openspec archive` aborts in the spec rebuild and changes no file, because `retire_capabilities` does not delete a spec that holds text the deltas do not account for.
    - With it gone the archive removes the seven requirements and retires the spec.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass.
  - Verify (archive rehearsal, before the real archive): on a copy of `openspec/` under `/tmp/`, with that sentence deleted, `openspec archive m5-import-and-chat --yes` prints "Specs updated successfully." and archives the change; the copy has no `openspec/specs/ai-daily-quota/` directory; `openspec validate --specs --strict` passes there. The real archive ends the same way.
  - Verify (end state; every hit has an owning task above, this task edits none): a grep over `docs/`, `README.md`, `CONTEXT.md`, `AGENTS.md` and `openspec/glossary.md` finds none of `每日配额`, `daily quota`, `AI_DAILY_QUOTA`, `quota-exceeded`, `分块提炼`, `最近 10 轮`, `emits TreeOps only` and `streamOps`; `openspec/glossary.md` also has no `额度` (12.1); that word is asserted on the glossary only, because a doc may use it for the provider-side spending cap. Three places are exempt as history: the PRD's version-history line, `docs/stage-pipeline-log.jsonl`, and the TECH §9 M4 milestone row, which records that M4 shipped the quota.

Suggested fixture level: none - documentation, decision records and the archive of this change only; the checks are the docs and decisions gates and the archive rehearsal.
Minimal mergeable slice: 12.1 - the proposed records and the vocabulary merge alone. 12.2 waits for the live evidence.

## Spec coverage

Each requirement of this change, with the tasks that prove its scenarios. Removed requirements name the task that deletes the behaviour.

| Capability           | Requirement                                                                 | Tasks                   |
| -------------------- | --------------------------------------------------------------------------- | ----------------------- |
| `ai-daily-quota`     | Platform AI requests are limited per user per day (removed)                 | 1.1                     |
| `ai-daily-quota`     | Only admitted platform requests are counted (removed)                       | 1.1                     |
| `ai-daily-quota`     | A ledger failure does not block AI (removed)                                | 1.1                     |
| `ai-daily-quota`     | Counting is atomic per user (removed)                                       | 1.3                     |
| `ai-daily-quota`     | The day follows Asia/Shanghai (removed)                                     | 1.3                     |
| `ai-daily-quota`     | The limit comes from server environment (removed)                           | 1.3, 1.4                |
| `ai-daily-quota`     | Usage is stored per user, day and mode under RLS (removed)                  | 1.3                     |
| `ai-generate-api`    | Success streams op events and exactly one terminal event                    | 1.1                     |
| `ai-generate-api`    | Generate published contract matches                                         | 1.1                     |
| `ai-generate-api`    | Generate answers 429 over the daily quota (removed)                         | 1.1                     |
| `ai-generate-api`    | Published contract matches (removed)                                        | 1.1                     |
| `ai-grow-api`        | Grow accepts only JSON from a signed-in session                             | 1.1                     |
| `ai-grow-api`        | Grow JSON body is byte-bounded at 1 MiB                                     | 1.1                     |
| `ai-grow-api`        | Grow request body is validated before streaming                             | 1.1                     |
| `ai-grow-api`        | Grow published contract matches                                             | 1.1                     |
| `ai-grow-api`        | Grow answers 429 over the daily quota (removed)                             | 1.1                     |
| `topic-generation`   | Generation failure notices use fixed texts                                  | 1.2                     |
| `topic-generation`   | Failure notices use fixed texts (removed)                                   | 1.2                     |
| `topic-generation`   | Topic input appears only on an empty map                                    | 5.4, 5.6, 10.4          |
| `node-grow`          | Grow failure notices use fixed texts                                        | 1.2                     |
| `node-grow`          | Grow notices use fixed texts (removed)                                      | 1.2                     |
| `node-grow`          | Grow is offered on any single node                                          | 5.4, 10.4               |
| `node-grow`          | Generation and Grow share one session lock                                  | 5.4, 10.4               |
| `ai-provider`        | The provider port streams events                                            | 2.1, 2.3, 2.4, 3.3, 6.8 |
| `ai-provider`        | A task carries its tools and prior messages                                 | 2.2, 2.3, 2.6, 3.3, 6.8 |
| `ai-provider`        | A text task may answer in words only                                        | 2.3, 6.8                |
| `ai-provider`        | Failed attempts retry once only before the first op                         | 2.3, 2.4, 2.5, 6.8      |
| `ai-provider`        | Generation has a total time limit                                           | 2.5                     |
| `ai-provider`        | Import, Chat and Summary have an idle time limit                            | 2.5, 3.3, 6.8           |
| `ai-provider`        | Import emits only validated ops under the target                            | 3.1, 3.2                |
| `ai-provider`        | Import is bounded by truncation                                             | 3.1                     |
| `ai-provider`        | Import runs until the model stops                                           | 3.2, 3.3                |
| `ai-provider`        | Import instruction states one contract                                      | 3.2                     |
| `ai-provider`        | Chat sees the whole map as an addressable outline                           | 6.1, 6.6                |
| `ai-provider`        | Chat emits only validated ops through four tools                            | 6.2                     |
| `ai-provider`        | Chat turns are bounded                                                      | 6.6, 6.8                |
| `ai-provider`        | Chat instruction states one contract                                        | 6.6                     |
| `ai-provider`        | Chat changes are counted once                                               | 6.4                     |
| `ai-provider`        | Prior chat turns are rendered as messages                                   | 6.5                     |
| `ai-provider`        | The Summary task condenses earlier conversation                             | 6.7, 6.8                |
| `ai-provider`        | Mock Import, Chat and Summary scripts are deterministic                     | 2.4, 3.3, 6.8           |
| `ai-provider`        | Errors never leak provider detail or user input                             | 3.3, 6.8                |
| `ai-provider`        | Every adapter honours the same provider contract                            | 3.3, 6.8                |
| `ai-provider`        | User endpoint responses are byte-bounded                                    | 2.7, 2.8, 3.3, 6.8      |
| `ai-import-api`      | Import accepts only JSON from a signed-in session                           | 4.1                     |
| `ai-import-api`      | Import JSON body is byte-bounded at 1 MiB                                   | 4.1                     |
| `ai-import-api`      | Import request body is validated before streaming                           | 3.2, 4.1                |
| `ai-import-api`      | Import resolves its provider like Generate and has no quota                 | 4.1                     |
| `ai-import-api`      | An import that does not fit the context is refused before the provider call | 8.7                     |
| `ai-import-api`      | Import streams op events and exactly one terminal event                     | 4.1                     |
| `ai-import-api`      | Import ops only add nodes under the target                                  | 3.1, 4.1                |
| `ai-import-api`      | Import output is truncated at its caps                                      | 3.1, 4.1                |
| `ai-import-api`      | The pasted text is neither stored nor logged                                | 4.1                     |
| `ai-import-api`      | Import published contract matches                                           | 4.1, 8.7                |
| `text-import`        | The empty-canvas form imports pasted text                                   | 5.4, 5.6                |
| `text-import`        | The node menu imports pasted text under a node                              | 5.4, 5.7                |
| `text-import`        | The import request carries the text and the outline                         | 5.2                     |
| `text-import`        | Nothing changes before the first import op                                  | 5.4, 5.5                |
| `text-import`        | A map-scope import names the map                                            | 5.4                     |
| `text-import`        | A node-scope import appends under the target                                | 5.4, 5.5                |
| `text-import`        | An import is one undo step                                                  | 5.4                     |
| `text-import`        | Import shares the AI session lock                                           | 5.4                     |
| `text-import`        | Stop, interruption and leaving keep partial import results                  | 5.4, 5.5, 5.8           |
| `text-import`        | A rejected import op reverts the whole import                               | 5.5                     |
| `text-import`        | Import failure notices use fixed texts                                      | 5.3, 5.5                |
| `text-import`        | Imported content is saved by autosave                                       | 5.4, 5.8                |
| `canvas-editing`     | Context menu                                                                | 5.7                     |
| `chat-history`       | A map's chat history is an append-only list of turns and summaries          | 7.1, 7.3                |
| `chat-history`       | Chat history is isolated per user by row-level security                     | 7.1, 7.3                |
| `chat-history`       | Deleting a map deletes its chat history                                     | 7.1                     |
| `chat-history`       | The model sees the latest summary and the turns after it                    | 7.3, 9.2                |
| `chat-history`       | The panel sees every turn and where summaries took over                     | 7.2, 7.3, 7.4           |
| `chat-history`       | History read route                                                          | 7.4                     |
| `chat-history`       | History clear route                                                         | 7.4                     |
| `chat-history`       | History routes published contract matches                                   | 7.4                     |
| `ai-context-budget`  | The context length is configured with the model                             | 8.2, 8.4                |
| `ai-context-budget`  | Occupancy is estimated from the request text                                | 8.1                     |
| `ai-context-budget`  | Chat occupancy is calibrated by the map's last reported usage               | 8.1, 9.3                |
| `ai-context-budget`  | A request fits within four fifths of the context length                     | 8.1                     |
| `ai-context-budget`  | Each chat turn records its estimate and reported usage                      | 9.2                     |
| `ai-context-budget`  | A chat that does not fit is compacted in a fixed order                      | 9.3                     |
| `ai-context-budget`  | A summary request is retried once and fails closed                          | 9.3                     |
| `ai-context-budget`  | A summary covers the model's view and leaves the turns stored               | 7.3, 9.3                |
| `ai-context-budget`  | An import that does not fit is refused                                      | 8.7                     |
| `provider-settings`  | A user has at most one provider configuration                               | 8.3, 8.4                |
| `provider-settings`  | Settings API                                                                | 8.4                     |
| `provider-settings`  | Settings page                                                               | 8.5                     |
| `ai-chat-api`        | Chat accepts only JSON from a signed-in session                             | 9.1                     |
| `ai-chat-api`        | Chat JSON body is byte-bounded at 1 MiB                                     | 9.1                     |
| `ai-chat-api`        | Chat request body is validated before streaming                             | 6.3, 9.1                |
| `ai-chat-api`        | Chat requires a map the user owns                                           | 9.1                     |
| `ai-chat-api`        | Chat resolves its provider like Generate and has no quota                   | 9.1                     |
| `ai-chat-api`        | The stored history is read before the stream opens                          | 9.2, 9.3                |
| `ai-chat-api`        | Chat streams reply text, ops and exactly one terminal event                 | 6.4, 9.1                |
| `ai-chat-api`        | Chat ops stay within the chat vocabulary                                    | 6.2, 9.1                |
| `ai-chat-api`        | Chat refusals for context are error events                                  | 9.3                     |
| `ai-chat-api`        | The client can stop a chat                                                  | 9.1                     |
| `ai-chat-api`        | A chat turn is stored when its stream ends                                  | 9.2                     |
| `ai-chat-api`        | Chat logs carry no conversation or map text                                 | 9.1, 9.2                |
| `ai-chat-api`        | Chat published contract matches                                             | 9.1, 9.3                |
| `chat-panel`         | The 对话 button opens a docked chat panel                                   | 10.8                    |
| `chat-panel`         | The stored history loads when the panel first opens for a map               | 10.6, 10.8              |
| `chat-panel`         | The panel lists turns and summary dividers                                  | 10.8                    |
| `chat-panel`         | Sending a message starts a chat session                                     | 10.2, 10.4, 10.8        |
| `chat-panel`         | Chat shares the AI session lock                                             | 10.4, 10.8              |
| `chat-panel`         | A chat turn is one undo step                                                | 10.4                    |
| `chat-panel`         | Stop and leaving keep the applied edits                                     | 10.4, 10.9              |
| `chat-panel`         | Closing the panel leaves the chat session running                           | 10.4, 10.5, 10.8        |
| `chat-panel`         | Chat edits under a collapsed node expand it                                 | 10.4, 10.5, 10.9        |
| `chat-panel`         | A failed chat keeps what arrived                                            | 10.5                    |
| `chat-panel`         | A rejected chat op rolls the turn back                                      | 10.5                    |
| `chat-panel`         | Chat notices use fixed texts                                                | 10.2, 10.3, 10.5        |
| `chat-panel`         | The panel shows when AI is unavailable                                      | 10.5, 10.8              |
| `chat-panel`         | 清空对话 clears the map's history after confirmation                        | 10.1, 10.6, 10.8        |
| `chat-panel`         | Replies render as Markdown that cannot load or navigate                     | 10.7                    |
| `chat-panel`         | Chat edits are saved by autosave                                            | 10.4, 10.9              |
| `chat-panel`         | A turn that ends in the open panel hands focus to the message input         | 10.10                   |
| `chat-panel`         | The list follows the newest turn                                            | 10.11                   |
| `ai-live-acceptance` | Platform live spec checks the latency acceptance                            | 11.1, 11.2              |
