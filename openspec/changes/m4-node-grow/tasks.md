# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D1:

- The task port, Grow tasks and outline belong to `ai`. The quota ledger belongs to `account`. The AI source port, AI session, Grow session, menu and notices belong to `map`.
- `ai` never imports `account` or `map`; it reaches map types only through `ai/acl/map.ts`.
- Only `src/app/server/ai-services.ts` constructs adapters. Only `src/app/server/` calls the ledger.
- Components never import infrastructure.

**Tests and docs.**

- TDD is required, and coverage is ≥ 90% per file. Every new `src/**` file ships its paired test.
- Each task lands the docs its own work makes stale (design D12), and its verify clause names those doc lines.
- **Critical Paths.** These are `db/migrations/`, `src/contexts/account/`, `src/contexts/ai/infrastructure/providers/`, `src/app/api/`, `src/app/server/`, `constraints.yaml`, `AGENTS.md`, `scripts/e2e-server.mjs` and `playwright.config.ts`.
  - A task that edits one of them flags it in its PR.
  - Account and migration tasks attach real-Postgres `pnpm test:integration` evidence.
  - Tasks that touch `constraints.yaml`, `AGENTS.md` or the e2e configuration attach `pnpm test:guardrails` evidence.

**No real key.** Every task verifies with the mock provider or injected wire fixtures. The only exception is 6.2, the owner's opt-in live run (decision 0039, as amended by 0049).

**Verification tiers.**

| Tier        | What it is                                                                   |
| ----------- | ---------------------------------------------------------------------------- |
| unit        | Vitest in node or jsdom; the per-file coverage gate.                         |
| integration | `pnpm test:integration` against real Postgres (RLS, grants, migrations).     |
| contract    | `pnpm test:contract` (OpenAPI snapshot).                                     |
| smoke       | `pnpm dev:bg && pnpm smoke` (hurl); the verification server forces the mock. |
| e2e         | `pnpm e2e` (Playwright, own server and database, mock provider).             |
| live        | `pnpm e2e:live`, local only, with the owner's key (6.2).                     |

**Scenario naming.** A task's verify clause names the spec scenarios it proves, as `<capability> "<scenario>"`.

**Ordering.** Every edge below is a real dependency:

1. These have no prerequisites: 1.1, 2.1, 3.1, 3.2, 5.1, 5.2 and 7.1.
2. AI:
   - 1.2 needs 1.1.
   - 2.2 needs 1.1 and 2.1.
   - 2.3 needs 1.2 and 2.2.
3. Quota: 3.3 needs 3.2.
4. Routes:
   - 4.1 needs 1.2.
   - 4.2 needs 3.1, 3.3 and 4.1.
   - 4.3 needs 2.3 and 4.2.
5. Editor:
   - 5.3 needs 5.1 and 5.2.
   - 5.4 needs 5.3.
   - 5.5 needs 4.3 and 5.4.
6. Live:
   - 6.1 needs 5.5 and 7.1.
   - 6.2 needs every task except 7.2.
7. 7.2 needs 6.2.

## 1. Task-based provider port (ai)

- [ ] 1.1 Generalise the assembler contract and the turn loop in `ai/application` (design D2).
  - `OpAssembler.assemble(input)` returns `TreeOp[]` and exposes an `accepted` count of calls that passed validation. The Generate assembler returns `[]` or one op.
  - `runTurnLoop` takes the assembler factory and `maxTurns` from its caller. It rejects an attempt with no accepted call, instead of one with no op.
  - The adapters still pass the Generate assembler and 4 turns, so behaviour is unchanged.
  - Verify (unit):
    - Every existing `op-assembler`, `turn-loop`, adapter and mock test passes unchanged in meaning: ai-provider "No tool call is invalid output", "Two-turn skeleton", "Turn limit", "Total bound".
    - A new turn-loop test: an accepted call that yields no op ends the attempt normally.
- [ ] 1.2 Replace the topic-shaped request with `AiTask` (design D2).
  - `Provider.streamOps(task, signal)`. `generateTask(topic, rootId)` builds today's Generate.
  - The three adapters read `system`, `user`, `tool`, `maxTurns` and `effort` from the task.
  - `generate()` takes the task and logs `mode`.
  - The generate route and `ai-services.ts` pass `generateTask`.
  - TECH §5.1: the port text and the `GenerateRequest` block become the task port.
  - Verify (unit):
    - The shared contract suite and all adapter tests stay green: ai-provider "Same contract for every adapter", "Same instruction for real adapters", "Retry succeeds", "Slow provider".
    - The Claude Generate request still carries effort `medium`.
    - The `ai.generate` log entry carries `mode: "generate"` (ai-provider "User configuration logged by source only" plus the mode field).
    - `pnpm docs:check` passes.

Suggested fixture level: expanded - Critical Path (`src/contexts/ai/infrastructure/providers/`, `src/app/server/`): the refactor touches every adapter and the generate route, where a regression bills the platform key or breaks Generate.
Minimal mergeable slice: 1.1 - the assembler and loop generalisation is green alone because the adapters keep passing the Generate assembler; 1.2 then swaps the port.

## 2. Grow tasks (ai)

- [ ] 2.1 Add the Grow request schema and the outline renderer (design D3).
  - The schema (`ai/domain`) is strict:
    - `action`, `targetId`, `title` and `roots` of `{ id, text, children }`;
    - unique non-empty ids, and a target that exists;
    - for condense, at least two target children;
    - validation that does not recurse on the JavaScript stack.
  - `renderOutline(title, roots, targetId)` (`ai/application`) renders the title line, indented node lines with the primary tree first, the target marker, and `cN` aliases on the target's children. It returns the alias-to-id map.
  - Verify (unit):
    - ai-provider "Outline content".
    - Schema cases for ai-grow-api "Unknown target", "Duplicate id", "Note field sent", "Condense on one child" and "Deep nesting": a 20000-level body is rejected without throwing.
- [ ] 2.2 Add the Grow tools, assemblers, instructions and `growTask(action, input)` (design D4, D5).
  - The tools are `add_children` (no `parentId`), `replace_children` and `keep_children`, defined beside the Generate tool.
  - There are four constant instructions. A Grow task uses 1 turn and effort `low`.
  - TECH §5.4 states the whole-map context, and §5.5 the Grow content rules.
  - Verify (unit):
    - ai-provider "Expand truncates at seven", "Examples truncate at four", "Second call dropped", "Condense ops", "Condense with an unknown alias", "Condense keeps everything" and "Instruction content".
    - Each assembler rejects malformed input as `ProviderOutputError`.
    - `pnpm docs:check` passes.
- [ ] 2.3 Run Grow tasks through every adapter and add the mock Grow scripts (design D2, D6).
  - The Claude adapter sends the task's effort.
  - The shared contract tests run every Grow action against each adapter's injected transport.
  - The mock selects its script by action, and a reserved target text overrides it.
  - Verify (unit):
    - ai-provider "Same Grow contract for every adapter", "One request per attempt", "Grow effort", "No tool call", "Deterministic expand" and "Scripted error after one op".
    - Mock condense keeps `c1` as `精简 1`; `mock:keep-all` emits no op.

Suggested fixture level: expanded - Critical Path (`src/contexts/ai/infrastructure/providers/`): new tools and output validation decide what a model may change in a user's map.
Minimal mergeable slice: 2.1 - the schema and renderer are pure and unused until 2.2. 2.2 is green without adapters through the assembler tests; 2.3 wires the adapters and the mock.

## 3. Daily quota ledger (account)

- [ ] 3.1 Add `AI_DAILY_QUOTA` to `src/shared/env.ts`: a positive integer, default 200, empty counts as unset (design D7).
  - Document it in `.env.example` and TECH §8.
  - Verify (unit): ai-daily-quota "Default" and "Invalid value" (`0`, `-1` and `ten` throw naming the variable); the verbatim `.env.example` still loads.
- [ ] 3.2 Add migration `db/migrations/0003_ai_usage.sql` (design D7): the table, its checks, the forced RLS policy `ai_usage_owner`, and grants SELECT/INSERT/UPDATE to `mindsprout_app`.
  - Document `ai_usage` in TECH §3, replacing the planned columns, together with its RLS and grants paragraph.
  - Verify (integration):
    - ai-daily-quota "Isolation", "Missing identity" and "Grants".
    - A row with `calls = 0` or an unknown mode is rejected.
    - Deleting a user deletes the user's rows.
    - The migration runs atomically with the existing migration suite.
- [ ] 3.3 Add the ledger: the `consumeAiQuota(userId, mode, limit, at)` application port in `account/application`, and its Postgres store in `account/infrastructure`. The store uses the RLS transaction, the per-user advisory transaction lock, the Asia/Shanghai day and the conditional upsert (design D7).
  - Expose it to the composition root through `src/app/server/account-services.ts`.
  - Verify (integration):
    - ai-daily-quota "Last call of the day", "Over the limit", "Modes share one limit", "Concurrent last call" (parallel consumes on two connections), "Midnight in Shanghai" and "UTC midnight is not a boundary" (with injected `at`).
    - Another user's count is never touched.

Suggested fixture level: expanded - Critical Path (`db/migrations/`, `src/contexts/account/`): RLS isolation and a spend bound that is a first-deployment prerequisite.
Minimal mergeable slice: 3.1 - the env field is self-contained. 3.2 is green alone through migration integration tests, and 3.3 builds the ledger on top.

## 4. Routes (app)

- [ ] 4.1 Extract `src/app/server/ai-route.ts` from the generate route (design D8).
  - `admitAiRequest` holds the 415, 401, 413, 400 and 503 sequence, and `streamTreeOps` holds the SSE framing. Generate becomes a thin caller, with no behaviour change.
  - Verify (unit): every existing generate route test passes unchanged: ai-generate-api "Form-encoded body", "Binding mismatch", "Declared overflow before provider resolution", "Blank topic", "AI disabled", "Mock generation streams to done", "Error after partial output" and "Browser stops the request".
- [ ] 4.2 Add the quota to the admission sequence (design D7, D8).
  - Admission counts only `source: 'platform'`, after provider resolution. Over the limit it answers 429 `quota-exceeded`.
  - Generate passes `mode: 'generate'`. Add the 429 response to `/api/ai/generate` in `schemas/openapi.yaml`.
  - TECH §8: the quota paragraph, and the CONTEXT quota invariant.
  - Verify (unit, ledger faked):
    - ai-generate-api "Over quota" and "Validation first".
    - ai-daily-quota "Invalid body not counted", "User provider not counted", "Failure not refunded" and "Administrator".
    - The connection-test route never calls the ledger.
  - Verify (contract): ai-generate-api "Contract snapshot". `pnpm docs:check` passes.
- [ ] 4.3 Add `POST /api/ai/grow` (`src/app/api/ai/grow/route.ts`).
  - It uses the 2.1 schema, a 1 MiB bound (`MAX_MAP_BODY_BYTES`), `growTask` and `mode: 'grow'`.
  - Register it in `schemas/openapi.yaml`, in `smoke/api.hurl` (401, 400 and a mock 200 `expand`), and in the `constraints.yaml` `key_api_routes` inventory.
  - Verify (unit): ai-grow-api "Form-encoded body", "Signed out", "Binding mismatch", "Declared overflow", "Chunked overflow", "Deep nesting", "AI disabled", "Unusable user configuration", "Mock expand streams to done", "Mock condense streams its ops", "Stateless" and "Browser stops the request".
  - Verify (contract): ai-grow-api "Contract snapshot".
  - Verify (smoke): ai-grow-api "Smoke against the verification server".
  - `pnpm test:guardrails` passes.

Suggested fixture level: expanded - Critical Path (`src/app/api/`, `src/app/server/`, `constraints.yaml`): a new authenticated public route and the spend gate of both AI routes.
Minimal mergeable slice: 4.1 - the extraction is behaviour-preserving and proven by the existing route tests. 4.2 adds the quota; 4.3 adds the new route.

## 5. Editor (map)

- [ ] 5.1 Turn `GenerateSource` into `AiSource` with `generate` and `grow` in `map/domain`, and extend the HTTP adapter (design D9).
  - The adapter shares one SSE reader. It maps 429 to `quota-exceeded` and 413 to `too-large`. `grow` builds `roots` from `id`, `text` and `children` only.
  - Update the CONTEXT map row (`AiSource`).
  - Verify (unit, fetch faked):
    - The grow body has no note, colour, collapsed or position field (node-grow "Notes stay private" at the adapter).
    - 429 and 413 give the new codes, and every existing generate-source test stays green.
- [ ] 5.2 Extract the AI session machinery from `editor-store.ts` into `editor-store/ai-session.ts`, with no behaviour change (design D9).
  - The machinery is the session token, lock, group, receive, reject, fail and end paths.
  - Verify: every existing editor-store and generation test passes unchanged (topic-generation "Undo completed generation", "Stop", "Mid-stream error" and "Reducer rejection"), and `editor-store.ts` drops well under 700 lines. `pnpm e2e` generation specs pass.
- [ ] 5.3 Add the Grow session (`editor-store/grow.ts`) and the notices (design D9).
  - The refusals, the collapsed-target expansion on the first op, and the keep-all notice.
  - The Grow notice table and prefixes, and the shared `quota-exceeded` notice for Generate and Grow.
  - The topic form is not offered while a Grow session runs.
  - Verify (unit, fake `AiSource`):
    - node-grow "Expand appends", "Reframe replaces", "Condense keeps subtrees", "Collapsed target", "Failure before the first op", "Undo reframe", "Undo condense", "Keep-all", "Edit refused during Grow", "Second Grow refused", "Mid-stream error", "Stop after the first op", "Reducer rejection", "Refusal", "Quota exceeded", "Map too large", "User provider error" and "Saved after completion" (autosave observed).
    - topic-generation "Quota exceeded" and "Grow on an empty root".
- [ ] 5.4 Register the `AI 生长` submenu and the Ctrl/Cmd+Enter shortcut (design D10).
  - The submenu is registered in the menu registry with its enablement; the shortcut lives in `selection-input.tsx`.
  - Verify (unit):
    - node-grow "Submenu on a leaf", "Submenu on the primary root", "Multi-node selection", "AI unavailable", "Shortcut on one node", "Shortcut while editing" and "Shortcut with two nodes selected".
    - canvas-editing "Menu on the primary root" (nine items).
- [ ] 5.5 Add the mock e2e Grow walk.
  - It walks menu → 展开 → undo, shortcut → 展开, 换个角度, and 精简 on `mock:keep-all`.
  - Screenshots go to `.run/ui-evidence/`, with zero console errors.
  - Verify (e2e):
    - node-grow "Floating root", "Expand appends", "Reframe replaces", "Keep-all" and "Shortcut on one node".
    - Undo after 展开 restores the map.

Suggested fixture level: compact - map application and UI over fixed contracts. No Critical Path is touched, and the session rules are proven by store tests that already exist for Generate.
Minimal mergeable slice: 5.1 - the port and adapter change is unit-tested alone and inert until the store calls `grow`. 5.2 is independent and behaviour-preserving. 5.3, 5.4 and 5.5 build on both.

## 6. Live acceptance

- [ ] 6.1 Extend the platform live spec (`e2e/ai-live.spec.ts`) to run 展开 once on the first first-level node after the generation (design D11).
  - Implement decision 0049 in the rule sources, all stating one generation plus one 展开: AGENTS Important Development Note 5, the verification matrix row, the "What agents may not do" bullet, the CONTEXT forbidden-logic row and `constraints.yaml`.
  - Verify: the default `pnpm e2e` still collects no live spec and reports no skipped test (ai-live-acceptance "Default e2e"). `pnpm test:guardrails` and `pnpm docs:check` pass.
- [ ] 6.2 The owner runs `pnpm e2e:live` once with `AI_PROVIDER=openai-compatible`, dmxapi and `deepseek-v4.1-flash-1017`.
  - Verify: ai-live-acceptance "Live run over the OpenAI-compatible protocol" passes. The first-node, completion and 展开 timings are recorded in the Epic.

Suggested fixture level: expanded - gate integrity (`AGENTS.md`, `constraints.yaml`, the e2e live configuration) and the only path that spends a real key.
Minimal mergeable slice: 6.1 - the spec and rule-source change is provable without a key; 6.2 is evidence only.

## 7. Decisions and documentation

- [ ] 7.1 Add the proposed decision records and the vocabulary.
  - 0047 (architecture): the Grow protocol, the task port and the whole-map context, revising PRD §4 and TECH §5.4.
  - 0048 (feature): the daily quota.
  - 0049 (process): the live run size, amending 0039.
  - The glossary gains **GrowAction** and **AiMode**. CONTEXT closes the AI-mode open term.
  - PRD 0.6: §4 says the model sees the whole map; §9 records the quota answer.
  - TECH §10: drop the user-key quota question.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass.
- [ ] 7.2 Move 0047, 0048 and 0049 to `decisions/implemented/` with the live evidence. Add README Known Limitations: no quota for user providers, and no remaining-count display.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass. A grep over docs, README and CONTEXT finds no remaining claim that the model sees "not the whole tree", and none that the quota is "planned for M4".

Suggested fixture level: none - documentation and decision records only; the checks are the docs and decisions gates.
Minimal mergeable slice: 7.1 - the proposed records and vocabulary merge alone; 7.2 waits for the live evidence.
