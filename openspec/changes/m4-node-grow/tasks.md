# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D1:

- The task port, the `AiMode` and `GrowAction` unions, the Grow tasks and the outline renderer belong to `ai`.
- The quota ledger belongs to `account`. It uses its own `'generate' | 'grow'` union and never imports `ai`.
- The AI source port, the AI session, the Grow session, the menu and the notices belong to `map`.
- `ai` never imports `account` or `map`; it reaches map types only through `ai/acl/map.ts`.
- Only `src/app/server/ai-services.ts` constructs adapters.
- Only `src/app/server/` calls the ledger and applies the counting rule.
- Components never import infrastructure.

**Tests and docs.**

- TDD is required, and coverage is at least 90% per file. Every new `src/**` file ships its paired test.
- Each task lands the docs that its own work makes stale (design D12). Its verify clause names those doc lines.
- **Critical Paths.** These are `db/migrations/`, `src/contexts/account/`, `src/contexts/ai/infrastructure/providers/`, `src/app/api/`, `src/app/server/`, `constraints.yaml`, `AGENTS.md`, `scripts/e2e-server.mjs` and `playwright.config.ts`.
  - A task that edits one of them flags this in its PR.
  - Account and migration tasks attach real-Postgres `pnpm test:integration` evidence.
  - Tasks that touch `constraints.yaml`, `AGENTS.md` or the e2e configuration attach `pnpm test:guardrails` evidence.

**No real key.** Every agent task verifies with the mock provider or with injected wire fixtures. The only exception is 6.2, which is the owner's opt-in live run under decision 0039 as amended by 0049. 6.2 is an owner acceptance gate, not an agent issue.

**Verification tiers.**

| Tier        | What it is                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------- |
| unit        | Vitest in node or jsdom; the per-file coverage gate.                                           |
| integration | `pnpm test:integration` against real Postgres (RLS, grants, migrations).                       |
| contract    | `pnpm test:contract` (OpenAPI snapshot).                                                       |
| smoke       | `pnpm dev:bg && pnpm smoke` (hurl). The verification server forces the mock.                   |
| e2e         | `pnpm e2e` or `pnpm verify-ui "<title>"` (Playwright, own server and database, mock provider). |
| rehearsal   | `AI_PROVIDER=mock pnpm e2e:live`: the live spec's walk with no key.                            |
| live        | `pnpm e2e:live`, run locally by the owner with the owner's key (6.2).                          |

**Scenario naming.** A task's verify clause names the spec scenarios it proves, as `<capability> "<scenario>"`.

**Ordering.** Every edge below is a real dependency:

1. These have no prerequisites: 4.3, 5.1 and 7.1.
2. AI:
   - 1.1 needs 7.1.
   - 1.2 needs 1.1.
   - 2.1 needs 1.1.
   - 2.2 needs 1.2 and 2.1.
   - 2.3 needs 2.2.
3. Quota:
   - 3.1 needs 7.1.
   - 3.2 needs 7.1.
   - 3.3 needs 3.2.
4. Routes:
   - 4.1 needs 1.2.
   - 4.2 needs 3.1, 3.3 and 4.1.
   - 4.4 needs 2.3, 4.2 and 4.3.
5. Editor:
   - 5.2 needs 5.1.
   - 5.3 needs 5.1.
   - 5.4 needs 5.2.
   - 5.5 needs 5.3 and 5.4.
   - 5.6 needs 5.5.
   - 5.7 needs 5.5.
   - 5.8 needs 4.4, 5.6 and 5.7.
6. Live:
   - 6.1 needs 4.4, 5.7 and 7.1.
   - 6.2 needs every task except 7.2.
7. 7.2 needs 6.2.

## 1. Task-based provider port (ai)

- [x] 1.1 Add the `AiMode` and `GrowAction` unions in `ai/domain`. Generalise the assembler contract and the turn loop in `ai/application` (design D2).
  - Fixture triage (#455): issue type `refactor`; fixture level `expanded`; upstream suggested `expanded` (agree: shared provider loop and Critical Path adapters); blast radius is accepting empty model output, rejecting valid zero-op work, or changing Generate turn/retry behavior and platform spend. Governing invariant: an attempt completes only after at least one validated tool call, while an accepted call may emit zero ops; Generate keeps its assembler, four turns, retry, output, and timing behavior. Sibling surfaces: domain unions, Generate assembler, turn loop, Anthropic/OpenAI-compatible/mock call sites, shared adapter-test transport helper (including `provider-contract.ts` and `anthropic-connection.test.ts`), `generate()` retry/timing tests, and the later AiTask consumer (1.2, non-goal). Evidence floor: named existing provider tests plus the new zero-op acceptance test red before and green after, typecheck, boundaries, and mock-only adapter coverage.
  - Risk packs: Public API / CLI / script entry — selected, assembler and turn-loop contracts change; Config / project setup — not selected, no configuration; File IO / path safety / overwrite — not selected, no file IO; Schema / columns / units / field names — selected, `TreeOp[]`, `accepted`, `AiMode`, and `GrowAction` are exact type contracts; Auth / permissions / secrets — not selected, no key handling or logging changes and only injected/mock transports; Concurrency / shared state / ordering — selected, accepted-call counting and turn ordering decide completion; Resource limits / large input / discovery — selected, caller-owned `maxTurns` must preserve the four-turn and total bounds; Legacy compatibility / examples — selected, all named Generate assertions stay unchanged; Release / packaging / dependency compatibility — not selected, no dependencies; Error handling / rollback / partial outputs — selected, no accepted call remains invalid while accepted zero-op output completes normally; Documentation / migration notes — not selected, task 1.2 owns TECH task-port wording.
  - `OpAssembler.assemble(input)` returns `TreeOp[]` and exposes an `accepted` count of the calls that passed validation. The Generate assembler returns `[]` or one op.
  - `runTurnLoop` takes the assembler factory and `maxTurns` from its caller. It rejects an attempt that has no accepted call, instead of one that has no op. The adapters still pass the Generate assembler and 4 turns, so behaviour is unchanged.
  - Route every adapter-test call of `streamOps` through one helper in `tests/support/provider-transport.ts`. Task 1.2 then changes only that helper.
  - Verify (unit):
    - Existing `op-assembler` expectations migrate mechanically from `op`/`undefined` to `[op]`/`[]`. Assembler-level oracles prove each valid call, including an accepted zero-op call, increments `accepted` exactly once and each rejected call leaves it unchanged.
    - Replace the obsolete turn-loop no-op rejection with an explicit `resolves.toEqual([])` oracle. No-input natural end and all-empty turns through the caller's limit still reject with `ProviderOutputError`; "Two-turn skeleton", "Turn limit" and "Total bound" keep their behavior.
    - Existing adapter, mock, and `generate.test.ts` assertions stay behaviorally unchanged: no-tool-call retry, retry exhaustion/post-op failure, timeout, and the real-`runTurnLoop` fake are included.
    - Every direct adapter-test `streamOps` call, including `provider-contract.ts` and `anthropic-connection.test.ts`, goes through `tests/support/provider-transport.ts`.
    - New turn-loop test: an accepted call that yields no op ends the attempt normally; run it red against pre-change source and green after.
- [x] 1.2 Replace the topic-shaped request with `AiTask` (design D2).
  - Fixture triage (#458): issue type `refactor`; fixture level `expanded`; upstream suggested `expanded` (agree: provider port and generate route Critical Paths); blast radius is changed prompts/tools/turns/effort causing invalid maps or extra paid calls. Governing invariant: `generateTask(topic, rootId)` reproduces the existing Generate request byte-for-byte at the transport boundary, with mode generate, subject topic, empty aliases, four turns, medium Claude effort, and a fresh assembler per attempt. Sibling surfaces: Provider/AiTask, `generateTask`, all three adapters and shared contracts, `generate()` retry/log wrapper, generate route and ai-services tests, shared transport helper, and TECH §5.1–§5.3. Evidence floor: unchanged provider/retry/transport assertions plus new task/mode oracles red before and green after, typecheck, boundaries, docs, real-Postgres integration, and Generate smoke.
  - Risk packs: Public API / CLI / script entry — selected, Provider and route call signatures change; Config / project setup — not selected, no configuration; File IO / path safety / overwrite — not selected, no file IO; Schema / columns / units / field names — selected, exact AiTask fields, mode/action, subject and aliases; Auth / permissions / secrets — selected, logs gain only mode and retain source-only/no-key/no-content guarantees; Concurrency / shared state / ordering — selected, assembler factories remain fresh per attempt and retry ordering is unchanged; Resource limits / large input / discovery — selected, task-owned maxTurns and effort preserve four-turn/medium Generate bounds; Legacy compatibility / examples — selected, Generate wire prompts, tools, ops, retries and timing stay unchanged; Release / packaging / dependency compatibility — not selected, no dependencies; Error handling / rollback / partial outputs — selected, existing retry, post-op failure, timeout and abort behavior stays unchanged; Documentation / migration notes — selected, TECH §5.1–§5.3 names the task source and Generate-scoped turns.
  - The port becomes `Provider.streamOps(task, signal)`. `AiTask` carries `subject` and `aliases`, and `generateTask(topic, rootId)` builds today's Generate.
  - The three adapters read `system`, `user`, `tool`, `maxTurns` and `effort` from the task.
  - `generate()` takes the task and logs `mode`. The generate route passes `generateTask`.
  - `provider.test.ts` is rewritten for the new port. `ai-services.test.ts` and the test helper from 1.1 are updated mechanically, with their assertions unchanged.
  - Docs: TECH §5.1 (the task port replaces the `GenerateRequest` block); TECH §5.2 and §5.3 (the turn, acknowledgement and user-turn wording scoped to Generate, with the task as the source).
  - Verify (unit):
    - The shared contract suite and the adapter tests stay green: ai-provider "Same contract for every adapter", "Same instruction for real adapters", "Retry succeeds" and "Slow provider".
    - The Claude Generate request still carries effort `medium`.
    - The `ai.generate` log entry carries `mode: "generate"`, as in ai-provider "User configuration logged by source only" plus the mode field; it still contains no key or map content.
    - New `generateTask` assertions pin mode, absent action, topic subject, empty aliases, four turns, medium effort, root-bound fresh assemblers, and unchanged system/user/tool values; run these and the new mode-log assertion red before the port change and green after.
    - `pnpm docs:check` passes. Critical Path route evidence also runs `pnpm test:integration` and existing Generate smoke through `pnpm dev:bg && pnpm smoke`, followed by `pnpm dev:stop`.

Suggested fixture level: expanded - Critical Path (`src/contexts/ai/infrastructure/providers/`). The refactor touches every adapter and the generate route; a regression there bills the platform key or breaks Generate.
Minimal mergeable slice: 1.1 - the unions, the assembler and loop generalisation, and the test helper are green alone, because the adapters keep passing the Generate assembler. 1.2 then swaps the port.

## 2. Grow tasks (ai)

- [x] 2.1 Add the Grow request schema (`ai/domain`) and the outline renderer (`ai/application`) (design D3).
  - Fixture triage (#459): issue type `feature`; fixture level `expanded`; upstream suggested `expanded` (agree: strict parser plus unbounded-depth input); blast radius is stack exhaustion, quadratic prompt growth, cross-node id confusion, or private fields reaching the model. Governing invariant: every strict valid forest is processed iteratively in stable depth-first order, and only title/text/target markers/direct-child aliases reach the outline. Sibling surfaces: strict node/forest schemas, GrowAction union, target/condense refinement, iterative renderer, alias list/map, and later Grow task/route consumers (2.2/4.4, non-goals). Evidence floor: all named schema/outline cases plus 20000-level valid/invalid inputs red before and green after, paired tests, typecheck and boundaries.
  - Risk packs: Public API / CLI / script entry — selected, new `growRequestSchema` and `renderOutline` contracts; Config / project setup — not selected, no configuration; File IO / path safety / overwrite — not selected, in-memory input only; Schema / columns / units / field names — selected, exact four-field request, strict nodes, unique ids, target and condense rules; Auth / permissions / secrets — selected, notes, real ids, positions, colours and collapsed flags never enter model context; Concurrency / shared state / ordering — selected, primary-first depth-first order and direct-child alias order/map identity are deterministic; Resource limits / large input / discovery — selected, 20000-level validation/rendering is iterative and linear with no depth limit or truncation; Legacy compatibility / examples — not selected, new pure code has no existing caller and Generate remains untouched; Release / packaging / dependency compatibility — not selected, no dependencies; Error handling / rollback / partial outputs — selected, unknown targets, duplicate ids, unknown fields and invalid condense return validation failure without stack errors; Documentation / migration notes — not selected, TECH Grow context wording belongs to 2.2.
  - The schema is strict. It requires `action`, `targetId`, `title` and `roots` of `{ id, text, children }`, unique non-empty ids, and an existing target. For condense, the target needs at least two children. There is no depth limit, and validation is iterative.
  - `renderOutline(title, roots, targetId)` renders, iteratively:
    - the title line and the legend;
    - one depth-number line per node, with the primary tree first;
    - the target marker;
    - `cN` aliases on the target's children.
  - `renderOutline` returns the alias list and the alias-to-id map.
  - Verify (unit):
    - ai-provider "Outline content" and "Deep chain renders linearly".
    - Schema cases for ai-grow-api "Unknown target", "Duplicate id", "Note field sent" and "Condense on one child"; empty roots, empty ids, unknown request/node fields, and invalid actions are also rejected.
    - A valid 20000-level body parses successfully without throwing or truncation; the same body with a duplicate id at the deepest level returns `safeParse.success === false` without throwing (the schema half of "Deep valid nesting" and "Deep invalid nesting").
    - Outline oracles pin `Map title:`, one legend line, root depth 0, primary-before-floating depth-first lines, ` <<TARGET>>`, ordered `[cN]` prefixes and matching aliases/aliasToId entries, with no real ids, notes, positions, colours or collapsed flags. The 20000-node outline is shorter than 320000 characters.
- [x] 2.2 Add the Grow tools, assemblers and instructions, and `growTask(action, input)` (design D4, D5).
  - The tools are `add_children` (with no `parentId` or model child ids), `replace_children` and `keep_children`, defined beside the Generate tool without changing Generate. Strict Zod and literal wire schemas stay in parity (apart from established unsupported keywords): nested unknown fields are rejected, children/keep have `minItems: 1` only, and neither action-count lower bounds nor `maxItems`/40-character server caps exist. Long text is accepted.
  - Validate the entire first call, then truncate; malformed data even in a dropped tail rejects with no ops/allocated ids and `accepted === 0`. Every emitted op passes `parseTreeOp`.
  - The assembler judges only the first call it receives and ignores later calls without validating them. `accepted` counts valid zero-op calls; a fresh assembler is created per attempt.
  - Expand/examples emit one target `add_children` with the first 7/4 fresh-id children; reframe emits one target `replace_children` with the first 7 and also accepts a short first-child answer on a leaf. Tests assert complete op objects, exact ids/texts and `accepted === 1`.
  - Condense validates known unique aliases and nonempty supplied text. It updates changed kept children in current-child order, then deletes omitted children in current-child order, regardless of model keep order; explicit identical text emits no update. Test current c1/c2/c3/c4 with keep `[c3:new,c1:new]` → updates n1,n3 then deletes n2,n4; unknown/duplicate aliases, empty keep and empty text leave `accepted === 0`. Keep-all unchanged (including explicit identical text) returns zero ops with `accepted === 1` and completes the real turn loop normally in one turn.
  - There are four constant instructions. A Grow task uses 1 turn and effort `low`; per-action tests pin `mode/action/system/tool`, `user === renderOutline(...).text`, floating-target text as `subject`, ordered aliases and one-turn/low effort. System/tool contain no request map text. Two `createAssembler` calls independently accept their first call; target lookup remains non-recursive.
  - Docs: TECH §5.4 (the whole-map context: whole forest/no omission/no real ids/private fields) and §5.5 (all four Grow content rules, fixed instructions shared across adapters, counts and 40 characters as prompt targets). Do not change Generate or unresolved chat-mode scope.
  - Verify (unit):
    - ai-provider "Expand truncates at seven", "Examples truncate at four", "Short answer accepted", "Second call ignored", "Invalid first call", "Condense ops", "Condense keeps everything" and "Grow instruction content", plus the explicit reframe/condense/task cases above.
    - "Second call ignored" emits only first-call ops with `accepted === 1`; "Invalid first call" runs through the real loop so a later valid call cannot rescue it.
    - Every assembler rejects null/non-object, missing/wrong-typed fields, unknown top-level/nested fields, empty lists/text, Grow `parentId` and model child ids as `ProviderOutputError`; add malformed-overflow cases for expand/examples/reframe.
    - `pnpm docs:check` passes and the changed TECH sections are semantically reviewed.
  - Fixture triage (#463): issue type `feature`; fixture level `expanded`; upstream suggested group Critical Path `expanded` (override reason: this slice itself validates model calls and emits map-mutating ops). Blast radius: malformed model data becoming valid ops, wrong retry/first-call state, destructive condense order or adapter schema drift. Governing invariant: each attempt validates only its complete first call, emits just D4's bounded ops with server ids/current-child ordering, and accepts valid zero-op condense normally. Selected risk packs: parser/output validation, map-mutation integrity, error/partial-output semantics, docs compatibility. Sibling surfaces: tools/Zod/wire definitions, assemblers, iterative outline/target metadata, growTask/AiTask, real turn loop, TECH; adapters/mock remain 2.3. Evidence floor: all named/adversarial cases, real-loop retry/zero-op/fresh-assembler tests, full per-file coverage, typecheck/boundaries/docs gate.
- [x] 2.3 Run Grow tasks through every adapter, and add the mock Grow scripts (design D2, D6).
  - The Claude adapter sends the task's effort (`low` for Grow; existing Generate `medium` assertion unchanged). No route or paid/live key.
  - Shared four-action contract runs expand/examples/reframe/condense through Claude and OpenAI-compatible injected fetches and the mock's injected canonical script. A tool-use-ending turn makes exactly one transport request/script turn, completes successfully and emits complete expected TreeOps with deterministic server ids; condense asserts exact real updated/deleted ids in current-child order. Each real serialized request carries the action's identical instruction and single tool definition (name/description/inner schema), outline only in the user turn, 8000-token cap, and Claude `output_config.effort: low`.
  - Raw later-call matrix through each real adapter plus `generate()`:
    - valid first + complete same-tool input with unknown field → first op only, normal completion, one request on both;
    - invalid first + later valid, or natural end with no call → no first-attempt op/rescue; a distinguishable successful retry emits only its ops with exactly two requests;
    - valid expand + truncated later arguments → OpenAI buffers/no first-attempt op and retries once; Claude retains first op, ends `invalid-output` after one request with no retry;
    - valid first + well-formed unknown-tool call → adapter-level `invalid-output` (not ignored success), with the same protocol-specific buffered-vs-emitted prefix and retry counts.
  - Mock production selection is tested without an injected script: default texts/op types for all four actions; two expand runs have disjoint fresh ids; Grow invalid-first/refused/action-specific error-after-1 overrides work; Generate error-after-2 remains unchanged. Cross-mode reserved texts fall back to that mode's default script (Grow error-after-2 and Generate error-after-1 are not cross-mode aliases).
  - Condense scripts build keep lists from `aliases` and never parse the outline. With three children and differing c1, default condense updates c1 to `精简 1` then deletes c2/c3; error-after-1 emits only that update before provider-error with no retry. If c1 is already `精简 1`, error-after-1 emits zero ops and follows the ordinary pre-first-op retry rule; assert exact ops/attempt counts/terminal error for both. `mock:keep-all` emits zero ops and completes successfully in one attempt (not merely an empty failure result).
  - Pacing is 150 ms per emitted op, not per tool input. A public-mock fake-timer condense test observes successive update/delete emissions at separate intervals; keep-all needs no op delay and existing Generate pacing remains green.
  - Verify (unit): all named ai-provider scenarios above, including "Same Grow contract for every adapter", "Same Grow instruction for real adapters", "One request per attempt", "Grow effort", "No tool call", "Unfinished later call", "Deterministic expand" and "Scripted error after one op" (expand and both condense starting texts).
  - Grow time limit uses `generate()` with a real Grow task under fake timers: pending at 119999 ms, provider signal aborted/timeout at 120000 ms, one attempt, timer/listener cleanup.
  - Grow log test first proves distinct private title/node sentinels occur in `task.user`, then asserts one `ai.generate` entry with `mode: "grow"` and neither sentinel in any log argument. Assert no key/map text.
  - Run complete affected adapter, mock and generate suites; report line/branch/function/statement coverage for every touched production file, typecheck and boundaries.
  - Fixture triage (#466): issue type `feature`; fixture level `expanded` (agree: Critical Path providers/billing and model output). Blast radius: duplicate paid attempts, protocol-divergent invalid-output behavior, wrong condense deletion, leaked map text/keys, or nondeterministic timing. Governing invariant: every adapter delivers the same action task and first-call semantics, while transport-level malformed later calls preserve each protocol's buffered-vs-emitted prefix and existing retry rule. Selected risk packs: billing/key safety, adapter parity, malformed/partial outputs, mock determinism/timing/log privacy. Sibling surfaces: Claude/OpenAI transports, mock selection/playTurn/pacing, growTask/assembler, generate retry/timeout/logger. Evidence floor: full raw four-action/later-call matrices, no-script mock selection and both condense error cases, per-op fake timers, privacy/coverage and existing Generate contracts. Non-goal: route 4.4/live keys.

Suggested fixture level: expanded - Critical Path (`src/contexts/ai/infrastructure/providers/`). New tools and output validation decide what a model may change in a user's map.
Minimal mergeable slice: 2.1 - the schema and the renderer are pure and stay unused until 2.2. 2.2 is green without adapters through the assembler tests, and 2.3 wires the adapters and the mock.

## 3. Daily quota ledger (account)

- [x] 3.1 Add `AI_DAILY_QUOTA` to `src/shared/env.ts`: a positive integer, default 200, with an empty value counting as unset (design D7).
  - Fixture triage (#456): issue type `feature`; fixture level `expanded`; upstream suggested `expanded` (agree: production configuration for a spend bound); blast radius is silently disabling quota enforcement or leaking a malformed configured value into logs. Governing invariant: unset or empty yields numeric 200, every positive integer is preserved, and every other value fails loading with `AI_DAILY_QUOTA` in the error but never the input value. Sibling surfaces: `emptyAsUnset`, env schema/type inference, `EnvConfigError`, verbatim `.env.example` loading, and the later admission consumer (4.2, non-goal). Evidence floor: new env tests red before and green after, the complete existing env test file, and typecheck.
  - Risk packs: Public API / CLI / script entry — selected, parsed `Env` gains a numeric field; Config / project setup — selected, exact default and validation; File IO / path safety / overwrite — not selected, only the existing example-file read test; Schema / columns / units / field names — selected, positive integer request-count unit; Auth / permissions / secrets — selected, validation errors name the field but never echo its value; Concurrency / shared state / ordering — not selected, immutable config parsing; Resource limits / large input / discovery — selected, the configured bound must never silently default on invalid input; Legacy compatibility / examples — selected, existing environment cases and verbatim example keep passing; Release / packaging / dependency compatibility — not selected, no dependencies; Error handling / rollback / partial outputs — selected, fail-loud invalid values with safe field-only messages; Documentation / migration notes — selected, `.env.example` documents the default and remains loadable.
  - Docs: `.env.example`.
  - Verify (unit):
    - ai-daily-quota "Default": missing and empty both return numeric 200; a positive integer string returns that number.
    - ai-daily-quota "Invalid value": `0`, `-1`, `1.5`, and `ten` throw an error naming `AI_DAILY_QUOTA`, never the input value; run these tests red before the schema change and green after.
    - The verbatim `.env.example` still loads, and `pnpm vitest run src/shared/env.test.ts` plus `pnpm typecheck` pass.
- [x] 3.2 Add migration `db/migrations/0003_ai_usage.sql` (design D7). It creates the table and its checks, the forced RLS policy `ai_usage_owner`, and grants of SELECT, INSERT and UPDATE to `mindsprout_app`.
  - Fixture triage (#457): issue type `feature`; fixture level `expanded`; upstream suggested `expanded` (agree: migration, forced RLS, and spend-bound persistence); blast radius is cross-user usage exposure/write, missing cascade, or an over-privileged application role. Governing invariant: `ai_usage` contains only positive per-user/day/mode counts and is accessible to the non-owner application role only as the current RLS user. Sibling surfaces: users FK/cascade, existing RLS policy pattern, migration runner/atomicity suite, application grants, scratch Postgres integration database, and TECH §3. Evidence floor: new integration cases red before migration and green after, then the complete real-Postgres integration suite and docs gate.
  - Risk packs: Public API / CLI / script entry — not selected, no application API or ledger store yet; Config / project setup — not selected, no configuration; File IO / path safety / overwrite — selected, a new ordered SQL migration must run atomically through the existing runner; Schema / columns / units / field names — selected, exact columns, PK, checks, and date/mode/count semantics; Auth / permissions / secrets — selected, forced RLS, missing identity, exact grants, and non-owner role; Concurrency / shared state / ordering — not selected, concurrent consumption belongs to 3.3; Resource limits / large input / discovery — not selected, quota consumption belongs to 3.3/4.2; Legacy compatibility / examples — selected, migration 0001/0002 and every existing integration case remain green; Release / packaging / dependency compatibility — not selected, no dependencies; Error handling / rollback / partial outputs — selected, invalid rows and duplicate keys fail without partial migration; Documentation / migration notes — selected, TECH §3 replaces the planned token columns and documents actual RLS/grants.
  - Docs: TECH §3 documents `ai_usage`, replacing the planned columns, and its RLS and grants paragraph.
  - Verify (integration):
    - ai-daily-quota "Isolation": user A's rows are invisible and unwritable as user B, including WITH CHECK rejection of an insert carrying A's id. "Missing identity": unset or empty `app.user_id` yields no visible rows and rejects inserts.
    - ai-daily-quota "Grants": `mindsprout_app` has exactly SELECT/INSERT/UPDATE, does not own the table, and cannot DELETE; a duplicate `(user_id, day, mode)` key is rejected.
    - Catalog assertions prove the exact D7 columns (`user_id uuid`, `day date`, `mode text`, `calls integer`), not-null constraints, composite PK, cascading users FK, `calls > 0` and mode check definitions, enabled **and forced** RLS, and `ai_usage_owner`'s exact USING/WITH CHECK `user_id = nullif(current_setting('app.user_id', true), '')::uuid` expressions.
    - ai-daily-quota "User deletion cascades": deleting a user removes all and only that user's usage rows.
    - Rows with `calls = 0` or an unknown mode are rejected.
    - An actual-0003 forced-failure case modeled on db-migrate "Actual 0002" injects a migration-record failure and proves no `ai_usage` table, policy, grants, or 0003 migration record survives while 0001/0002 remain applied.
    - Run the new integration file red against pre-migration source and green after; the complete `pnpm test:integration` proves migration atomicity and no regression, and `pnpm docs:check` passes.
- [x] 3.3 Add the ledger (design D7):
  - the `consumeAiQuota(userId, mode, limit, at)` application port in `account/application`;
  - its Postgres store in `account/infrastructure`, which uses the RLS transaction, the per-user advisory transaction lock, the Asia/Shanghai day and the conditional upsert;
  - its exposure to the composition root through `src/app/server/account-services.ts`.
  - Verify (unit): paired mocked-`sql` tests for the store, covering statement order, the lock, the day expression, and the counted and exceeded branches. Also unit-test the `account-services` export.
  - Verify (integration):
    - ai-daily-quota "Last call of the day", "Over the limit" (at the ledger), "Modes share one limit", "Concurrent last call" (parallel consumes on two connections), "Midnight in Shanghai" and "UTC midnight is not a boundary" (with `at` injected).
    - Another user's count is never touched.
  - Fixture triage (#460): issue type `feature`; fixture level `expanded`; upstream suggested `expanded` (agree: RLS spend bound and concurrent transaction). Blast radius: cross-user quota mutation or excess calls admitted by races/day-boundary errors. Governing invariant: one RLS transaction binds the signed-in user, serializes that user across modes, sums the injected timestamp's Asia/Shanghai day, and increments only below the limit. Selected risk packs: auth/RLS isolation, transaction/concurrency integrity, limit/timezone correctness, integration evidence. Sibling surfaces: application port, Postgres store, composition root, existing migration/RLS schema; route admission/429/fail-open are non-goals until 4.2. Evidence floor: rigorous mocked-sql order/failure tests, exact composition-root delegation, and real Postgres counted/exceeded/shared-mode/concurrent/timezone/isolation cases with controlled overlap.

Suggested fixture level: expanded - Critical Path (`db/migrations/`, `src/contexts/account/`). This covers RLS isolation and a spend bound that is a first-deployment prerequisite.
Minimal mergeable slice: 3.1 - the env field is self-contained. 3.2 is green alone through the migration integration tests, and 3.3 builds the ledger on top.

## 4. Routes (app)

- [x] 4.1 Extract `src/app/server/ai-route.ts` from the generate route (design D8).
  - `admitAiRequest(request, { schema, maxBytes })` holds the 415, 401, 413, 400 and 503 sequence and returns either the error Response or the parsed generic body plus the complete successful `Extract<AiServiceForResult, { kind: 'service' }>` resolution, preserving both service and source for user-provider logs/error frames and later quota. No mode/quota option belongs here.
  - `streamTreeOps(resolved, task, signal)` consumes that full resolution and returns the complete SSE `Response` (including existing status/headers and op/done/error frames). Generate becomes a thin caller with no behavior change; generation logging stays in `generate()` and route-level `ai.generate.failed` safe-500 handling stays in the route.
  - Only body-read/JSON-parse failures collapse into schema validation; unexpected session/resolver failures bubble to the route's safe 500 catch. Streaming catches only `GenerationError` and rethrows unexpected errors. Abort/pre-abort emits no done and pre-abort emits zero bytes/no provider work; response cancel suppresses writes without awaiting iterator `return()`.
  - Move every shared admission case once into `src/app/server/ai-route.test.ts` with original status/body-read/call-order/no-provider-work assertions. Keep all other Generate tests effective over the real extracted helpers, including streamed overflow, provider-settings 503, safe 500/exact logging, exact user-source success/log and partial-error JSON/no done/no diagnostics, statelessness, response cancellation, unexpected stream-error rethrow and pre-aborted requests. Do not merely test a mocked helper.
  - Fixture triage (#464): issue type `refactor`; fixture level `expanded` (agree: authenticated public route/shared admission and SSE). Blast radius: auth/body/provider checks bypassed or reordered, user-source mislabeling, diagnostic leakage, or cancellation/stream hangs. Governing invariant: 415→401→413→400→503 and existing stream/source/error behavior are bit-for-bit preserved through one full-resolution helper seam. Selected risk packs: auth/admission order, public API compatibility, SSE partial-output/abort/error behavior, legacy tests. Sibling surfaces: account services, bounded body, ai-services resolution, generate wrapper/logging, route response and later 4.2/4.4 consumers. Evidence floor: complete moved/remaining unit matrix and per-file coverage, typecheck/boundaries, fresh mock-server smoke with 401/400/200 SSE, and server cleanup. Non-goals: quota/mode, Grow route, OpenAPI/smoke-contract changes.
  - Verify (unit): the moved and remaining generate tests keep their assertions, explicitly including ai-generate-api "Form-encoded body", "Binding mismatch", "Empty binding", "Declared overflow before provider resolution", "Blank topic", "AI disabled", "Mock generation streams to done", "Error after partial output" and "Browser stops the request" plus every additional case above.
  - Verify (runtime): `pnpm dev:bg && pnpm smoke` passes the existing Generate 401/400/mock-200 exact-SSE flow against the mock verification server; `pnpm dev:stop` leaves no server. Record fresh output in PR Runtime evidence; no paid keys or new smoke/OpenAPI entries.
- [x] 4.2 Add the quota to the admission sequence (design D7, D8).
  - Fixture triage (#467): issue type `feature`; fixture level `expanded`; upstream suggested `expanded` (agree: shared authenticated admission, public 429 contract and RLS ledger). Blast radius: provider calls before validation, platform/user miscounting, paid use over quota, fail-closed outages, or diagnostic leakage. Governing invariant: every request follows 415→401→413→400→503→quota, only platform-source success is counted once with no refund, user-source and connection tests bypass quota, and ledger failure serves uncounted with one safe warn. Selected risk packs: auth/admission order, public API compatibility, transaction/RLS integration, fail-open/error logging, legacy behavior, documentation/gate integrity. Sibling surfaces: `admitAiRequest`, Generate route, `aiServiceFor` source, `consumeAiQuota`/env/composition root, connection-test route, SSE generation failures/retries, OpenAPI/contract, `smoke/api.hurl`, `.github/workflows/ci.yml` (gate integrity), TECH/CONTEXT/AGENTS/README. Evidence floor: every named unit case at its real helper/resolver/route seam with a faked ledger and exact call-order/no-provider-work/log assertions, unchanged stream consumers, contract snapshot, fresh `AI_DAILY_QUOTA=1` real-RLS 200→429 smoke, integration ledger suite, guardrails/docs/static checks. Non-goals: Grow route (4.4), remaining-count endpoint/display, user-provider quota, refunds, paid/live provider calls.
  - Admission counts only `source: 'platform'`, and only after provider resolution. Over the limit, it answers 429 `quota-exceeded`. If the ledger throws, the request is served uncounted and a `warn` entry `ai.quota.failed` is logged, without the body or user content.
  - Generate passes `mode: 'generate'`.
  - Add the 429 response to `/api/ai/generate` in `schemas/openapi.yaml`.
  - Docs:
    - TECH §8: the quota paragraph, including fail-open on ledger failure.
    - CONTEXT: the quota invariant, and the `ai` row drops quota.
    - AGENTS: the Module Boundaries `ai` row drops quota.
    - README Known Limitations: replace "无配额…计划在 M4 提供" with "no quota for user providers" and "no remaining-count display". In the local-only line, "任何部署之前必须先有配额" drops the quota, which now exists, and keeps SSRF protection.
    - TECH §7: the directory line for `ai/` drops 配额 ("提供方、提示词、路由与配额边界"); the ledger lives in `account/`.
  - Verify (unit, ledger faked):
    - In `ai-route.test.ts`: ai-generate-api "Over quota" and "Validation first"; ai-daily-quota "Invalid body not counted" (Generate), "User provider not counted" (Generate), "Administrator" and "Ledger unavailable at admission". Extend every existing 415/401/413/400/both-503 case with zero consume calls. Over-limit proves provider resolution before consumption, exact 429 `{ "error": "quota-exceeded" }`, and zero `streamOps` calls (not zero resolution).
    - In `ai-services.test.ts`: retain the real-resolver proof that `AI_PROVIDER=mock` overrides a stored configuration without an account read; pair it with the platform-source consume assertion in `ai-route.test.ts` for ai-daily-quota "Mock counts a user with a stored configuration". Mocking `source: 'platform'` alone is not resolution evidence.
    - In `src/app/api/settings/provider/test/route.test.ts`: ai-daily-quota "Connection test not counted" runs the actual handler with the ledger faked as exceeded and asserts its normal response plus zero consume calls.
    - In `src/app/api/ai/generate/route.test.ts`: ai-daily-quota "Failure not refunded" runs the real Generate POST and stream/retry chain to terminal `invalid-output` after two provider attempts with exactly one consume call. A success case asserts exact consumption arguments: authenticated user id, `'generate'`, a non-default configured `AI_DAILY_QUOTA`, and the frozen/current request `Date`.
  - Verify (contract): ai-generate-api "Contract snapshot".
  - Verify (smoke): ai-generate-api "Smoke against the verification server" starts the server with `AI_DAILY_QUOTA=1` in both local evidence and `.github/workflows/ci.yml`; `smoke/api.hurl` keeps 401/400 uncounted cases and requires the same fresh user's first valid Generate to return the existing exact 200 SSE and second valid Generate to return exact 429 `{ "error": "quota-exceeded" }`. This is the first route-level proof of the real ledger under RLS. Record fresh startup, smoke and `pnpm dev:stop` output; no paid keys.
  - The smoke and CI workflow changes are in the PR boundary and gate-integrity review scope. `pnpm test:guardrails` and `pnpm docs:check` pass.
- [x] 4.3 Add `MAX_MAP_BODY_BYTES` (1048576) to `src/app/server/request-body.ts`, and use it in `src/app/api/maps/[id]/route.ts` in place of the literal (design D8).
  - Fixture triage (#453): issue type `refactor`; fixture level `expanded`; upstream suggested `expanded` (agree: shared export plus Critical Path route); blast radius is rejecting valid map writes or admitting writes over 1 MiB. Governing invariant: every map-write caller uses the same 1,048,576-byte bound with unchanged 413/`too-large` and 400/`invalid-map` behavior. Sibling surfaces: `readBoundedBody`, the maps PUT route, and the later Grow route consumer (4.4, non-goal here). Evidence floor: the unchanged maps-route, request-body, and HTTP repository-contract unit tests, `pnpm typecheck`, real-Postgres integration tests, and existing API smoke pass.
  - Risk packs: Public API / CLI / script entry — selected, a new shared export; Config / project setup — not selected, no configuration; File IO / path safety / overwrite — not selected, request bodies only; Schema / columns / units / field names — selected, the byte unit and exact 1,048,576 value are the contract; Auth / permissions / secrets — not selected, existing admission is untouched and the full route test remains; Concurrency / shared state / ordering — not selected, a stateless constant; Resource limits / large input / discovery — selected, existing exact-limit and overflow tests; Legacy compatibility / examples — selected, existing maps-route assertions stay unchanged; Release / packaging / dependency compatibility — not selected, no dependencies; Error handling / rollback / partial outputs — selected, preserve 413/`too-large` and 400/`invalid-map`; Documentation / migration notes — not selected, no behavior or documentation contract changes.
  - Verify (unit): `pnpm vitest run 'src/app/api/maps/[id]/route.test.ts' src/app/server/request-body.test.ts` passes with the existing map-write bound assertions unchanged; `pnpm typecheck` passes. These prove cloud-map-storage "Oversized body": a signed-in valid PUT of exactly 1,048,576 bytes returns 204 with exactly one map write; declared or streamed 1,048,577 bytes returns 413 `{ "error": "too-large" }` with no store write, and declared overflow performs no body read; malformed JSON or UTF-8 within the bound returns 400 `{ "error": "invalid-map" }` with no write.
  - Verify (Critical Path): `pnpm vitest run src/contexts/map/infrastructure/persistence/http-map-repository.test.ts` proves the HTTP half, and `pnpm test:integration` proves the Postgres half, of cloud-map-storage "Contract over HTTP and over the database"; both unchanged shared-contract bindings must pass. Existing API smoke proves "Round trip through the API": a signed-in valid `{ schemaVersion: 1, map }` PUT returns 204, then GET returns the identical envelope. Run `pnpm dev:bg && pnpm smoke`, followed by `pnpm dev:stop`.
- [x] 4.4 Add `POST /api/ai/grow` in `src/app/api/ai/grow/route.ts`.
  - Fixture triage (#469): issue type `feature`; fixture level `expanded`; upstream suggested `expanded` (agree: new authenticated public SSE route, shared quota/admission and gate inventory). Blast radius: bypassed auth/validation/quota, oversized/deep-body crashes, provider or map-store work on rejected requests, wrong grow-mode accounting, private text logs, or an unregistered public route. Governing invariant: the existing 415→401→413→400→503→quota sequence and SSE framing are reused unchanged with `growRequestSchema`, 1 MiB, `growTask` and `mode:'grow'`; only admitted platform calls count once; no request reads/writes stored maps. Selected risk packs: auth/public API, resource bounds/deep input, quota/billing, log privacy, cancellation/partial output, contract/gate integrity, legacy Generate compatibility. Sibling surfaces: shared `admitAiRequest`/`streamTreeOps`, Grow schema/task/assembler/mock, account/provider resolution, OpenAPI/snapshot, low-limit hurl fresh-user flow, constraints inventory and TECH. Evidence floor: every spec-named Grow and shared-admission unit case, exact call-order/no-work/quota args/log/save/abort assertions, contract snapshot, real-RLS `AI_DAILY_QUOTA=1` smoke with a distinct fresh Grow user, full per-file coverage, integration/static/guardrail/docs checks and server cleanup. Non-goals: editor 5.x, new provider behavior, remaining-count endpoint, user-provider quota and paid/live calls.
  - It uses the 2.1 schema, `MAX_MAP_BODY_BYTES`, `growTask` and `mode: 'grow'`.
  - Register it in:
    - `schemas/openapi.yaml`;
    - `smoke/api.hurl`, with the 401, 400 and mock 200 `expand` cases under `AI_DAILY_QUOTA=1`; register a distinct fresh Grow user so the earlier Generate user's exhausted budget cannot mask the 200 path, and keep its 401/400 uncounted;
    - the `constraints.yaml` `key_api_routes` inventory.
  - Docs: TECH §8, the grow route's checks and its 1 MiB bound.
  - Verify (unit, Grow specifics only; admission order is covered in 4.1 and 4.2):
    - ai-grow-api "Form-encoded body", "Binding mismatch", "Empty binding" and "AI disabled": covered once in `ai-route.test.ts` by running the shared admission cases in `grow` mode as well as `generate` mode.
    - ai-grow-api "Signed out", "Declared overflow", "Chunked overflow", "Validation at the limit", "Unknown target", "Duplicate id", "Note field sent", "Condense on one child", "Deep valid nesting", "Deep invalid nesting", "Unusable user configuration", "Grow over quota", "Grow validation first", "Counted as grow", "Mock expand streams to done", "Mock condense streams its ops", "Stateless" and "Browser stops the request".
    - ai-daily-quota "Over the limit" (Grow) and "User provider not counted" (Grow).
    - ai-provider "Grow logged without map text" at the route.
    - Safe 500 through the real Grow `POST`, with separate session and provider-resolver throws carrying a secret, title and node text: exact 500 `{ "error": "internal" }`, exactly one allow-listed `{ event: "ai.grow.failed", errorName: "Error" }` log entry, no secret/title/node text in response or logs, and zero provider, quota or map-store work. Generate's catch test cannot substitute for this new route.
  - Verify (contract): ai-grow-api "Contract snapshot".
  - Verify (smoke): ai-grow-api "Smoke against the verification server".
  - `pnpm test:guardrails` and `pnpm docs:check` pass.

Suggested fixture level: expanded - Critical Path (`src/app/api/`, `src/app/server/`, `constraints.yaml`). This is a new authenticated public route and the spend gate for both AI routes.
Minimal mergeable slice: 4.1 - the extraction preserves behaviour and is proven by the existing route tests. 4.3 is independent. 4.2 adds the quota, and 4.4 adds the new route.

## 5. Editor (map)

- [x] 5.1 Rename `GenerateSource` to `AiSource` across `src/` and `tests/`. The rename is mechanical: only `generate` exists so far, and there is no behaviour change.
  - Fixture triage (#454): issue type `refactor`; fixture level `expanded`; upstream suggested `expanded` (agree: exported port plus every consumer); blast radius is a missed type, adapter, editor-wiring, or fake reference breaking Generate despite a green partial rename. Governing invariant: `AiSource` retains exactly the existing `generate` method and runtime behavior, and no `GenerateSource` symbol remains in `src/` or `tests/`. Sibling surfaces: domain port and type test, HTTP adapter, app/editor/component wiring, editor store, test-support fake and all consumers, CONTEXT map row. Evidence floor: unchanged existing unit and e2e suites, typecheck, boundaries, zero-console-error UI evidence, and the zero-match rename check.
  - Risk packs: Public API / CLI / script entry — selected, the exported port and implementing/fake classes are renamed; Config / project setup — not selected, no configuration; File IO / path safety / overwrite — not selected, no file IO; Schema / columns / units / field names — not selected, no wire or persisted shape changes; Auth / permissions / secrets — not selected, no auth or secrets; Concurrency / shared state / ordering — not selected, no state or ordering logic changes; Resource limits / large input / discovery — not selected, no limits change; Legacy compatibility / examples — selected, `generate` remains the only method and all existing behavior/assertions stay unchanged; Release / packaging / dependency compatibility — not selected, no dependencies; Error handling / rollback / partial outputs — not selected, error logic is untouched and covered by unchanged suites; Documentation / migration notes — selected, CONTEXT names `AiSource` and `pnpm docs:check` must pass.
  - Docs: the CONTEXT map row (`AiSource`).
  - Verify: every existing unit and e2e test passes with its assertions unchanged, and `grep -r GenerateSource src tests` finds nothing (exit 1 expected). `pnpm typecheck`, `pnpm boundaries`, and `pnpm docs:check` pass. The domain type test proves `keyof AiSource` is exactly `'generate'`; unchanged HTTP/editor tests prove streaming, errors, and session wiring; e2e generation evidence includes screenshots and zero console errors. The diff contains only mechanical renames plus the CONTEXT row, with no assertion edits.
- [x] 5.2 Add `grow` to `AiSource` and to its HTTP adapter (design D9).
  - Map owns `GrowAction` and `GrowInput` (`action`, `targetId`, `title`, `roots: readonly MindNode[]`); `AiSource` exposes exactly `generate | grow`. Intentionally update the old exact-key type assertion; legacy compatibility means existing Generate behavior, not a one-method port. `pnpm typecheck` and `pnpm boundaries` prove structural implementers and map/ai ownership.
  - Share one SSE reader and one non-200 mapper between the methods; only the 413 outcome is method-specific.
  - Map 429 to `quota-exceeded` for both methods. Map 413 to `too-large` for `grow` only; Generate 413 remains `provider-error`.
  - `grow` recursively builds `roots` from `id`, `text` and `children` only, preserving forest/child order and dropping notes, colours, collapsed flags and positions at every depth. Its exact-body test also pins `/api/ai/grow`, POST, JSON content type, session binding and the caller signal.
  - Every fake source gains a functional, scriptable `grow`; the shared fake keeps existing Generate run indexing/controls and uses a separate Grow run list rather than duplicating queue machinery. Update the inline throwing source literal too.
  - Generate's `quota-exceeded` notice is exactly `今日平台 AI 次数已用完，请明天再试，或到设置页配置自己的模型`, with no generation prefix or user-source suffix. A store scenario proves unchanged map/title/history, session unlock, no ai-unavailable latch, and a second submission is accepted. Do not add Grow's `too-large` notice here.
  - Verify (unit, fetch faked):
    - node-grow "Notes stay private": decorated primary descendants and floating roots produce one strict equality assertion on the entire parsed request body; a substring-only note assertion is insufficient.
    - topic-generation "Quota exceeded": exact pure notice plus the store-visible unchanged-state/retry scenario above.
    - Status matrix: Grow 429 → `quota-exceeded`, Generate 429 → `quota-exceeded`, Grow 413 → `too-large`, Generate 413 → `provider-error`.
    - One positive Grow SSE case yields ops and completes on `done`, including a split frame; keep existing Generate framing, abort, network, 401 and 503 assertions unchanged rather than duplicating the matrix.
    - Every existing generate-source behavior test stays green.
  - Fixture triage (#461): issue type `feature`; fixture level `expanded`; upstream suggested group-level `expanded` (override reason: this slice itself changes the shared AiSource port, HTTP/SSE seam and privacy projection). Blast radius: private notes/presentation fields sent to the route/model, SSE regressions, wrong quota/too-large behavior, or fake-source drift. Governing invariant: map owns the Grow port, both methods share framing/status machinery, only id/text/children cross the wire recursively, and legacy Generate behavior remains unchanged except 429/quota notice. Selected risk packs: public-port integration, data privacy, legacy error compatibility. Sibling surfaces: domain types, HTTP serializer/reader/mapper, Generate notice/store, shared and inline fakes. Evidence floor: exact recursive body, four-status matrix, positive split-frame Grow SSE, exact pure+store quota scenario, scriptable fakes, existing Generate tests, full per-file coverage, typecheck and boundaries. Non-goals: Grow notices/session and routes/providers.
- [x] 5.3 Move the AI session machinery out of `editor-store.ts` into `editor-store/ai-session.ts`, with no behaviour change (design D9). This covers the session token, the lock, the group, and the receive, reject, fail and end paths.
  - `ai-session.ts` owns active-token creation/checks, Generate's History group, receive/reject/fail/end/Stop, generation-notice tracking and load-time abort/invalidation. It reads the current History through a getter because load replaces it; `editor-store.ts` retains the public surface and thin delegation only. Non-AI public/node-creation groups, editing lock guards and generic GroupCancelledError translation stay in the store.
  - Preserve every pre-existing assertion. Add a genuine paired `ai-session.test.ts`, not an import-only file or clones: after reducer rejection unlocks session one but its async iterator cleanup remains pending, start session two; old cleanup completion/failure must not unlock, close, abort or replace session two's notice, and session two still ends with one undo entry.
  - Fixture triage (#462): issue type `refactor`; fixture level `expanded` (agree: shared session lock/group/revert invariant). Blast radius: stale callbacks finalizing a replacement session, split History ownership, broken undo/revert or lock leaks. Governing invariant: complete/Stop/mid-stream failure produce exactly one undo unit, reducer rejection none, and only the active token can finalize its session against the current History. Selected risk packs: invariant-state, concurrency/shared state, legacy compatibility. Sibling surfaces: store apply/commit/load, History replacement, source cleanup, notices and autosave. Evidence floor: unchanged existing assertions plus the distinct paired race test, related/full coverage, typecheck/boundaries, and seven generation e2e scenarios with screenshots/zero console errors. Non-goal: any Grow behavior.
  - Verify:
    - Every existing editor-store and generation test keeps its assertions: topic-generation "Undo completed generation", "Stop", "Mid-stream error" and "Reducer rejection".
    - `editor-store.ts` no longer contains AI session-token, AI group or AI reject logic, and these exist only in `ai-session.ts`; no parallel token/finalizer path remains.
    - `pnpm vitest related --run src/contexts/map/application/editor-store/editor-store.ts src/contexts/map/application/editor-store/ai-session.ts` and per-file coverage pass; `pnpm verify-ui "topic-generation"` passes all seven scenarios with the prescribed screenshots and zero console errors.
- [x] 5.4 Add the Grow notices: a pure function beside `generation-notice.ts` (design D9), with a separate exported keep-all text constant and no session consumer. Expected test strings are independent spec literals, never production constants or concatenation logic.
  - Generic table matrix: `timeout`=`生成超时，请重试`, `provider-error`=`AI 服务出错，请稍后重试`, `invalid-output`=`AI 返回的内容无法使用，请重试`, `refused`=`AI 拒绝了这个请求，请换一个节点`, `network`=`网络连接失败，请检查网络后重试`, and Grow-only `too-large`=`导图太大，无法发送给 AI`. Every code uses `生长失败：` at zero ops and `生长中断：` at positive ops (include >1); user source appends exactly `（使用的是你在设置页配置的模型，请检查设置）`, while platform/omitted source has no suffix. Assert full strings for both prefixes with and without the suffix.
  - Fixed server-answer matrix, independent of zero/positive ops and user/non-user source wherever accepted: `ai-unavailable`=`生长失败：AI 未配置`; `provider-settings-unavailable`=`生长失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置`; `quota-exceeded`=`今日平台 AI 次数已用完，请明天再试，或到设置页配置自己的模型`; `unauthenticated`=`登录已过期，请在新标签页重新登录后继续编辑`.
  - Keep-all is exactly `精简完成：没有可精简的内容`, with no Grow failure prefix or provider suffix. Map/undo assertions, submenu disabling, navigation and session integration remain 5.5/5.6 non-goals.
  - Fixture triage (#465): issue type `feature`; fixture level `compact`; upstream suggested group-level `expanded` (override: one pure leaf function/constant and paired tests, no shared state/IO/route). Blast radius: wrong fixed text or prefix/suffix leakage into later sessions. Governing invariant: only the six generic codes vary by ops/source; special server answers and keep-all remain complete fixed strings. Selected risk packs: fixed-text legacy compatibility only. Sibling surfaces: generation-notice as reference, later Grow session consumers (non-goal). Evidence floor: the three full-string matrices above, per-file coverage, typecheck/boundaries.
- [x] 5.5 Add the Grow session core in `editor-store/grow.ts` (design D9). It covers:
  - Fixture triage (#468): issue type `feature`; fixture level `expanded`; upstream suggested group-level `expanded` (agree: shared session lock/group/revert plus destructive child replacement/deletion). Blast radius: pre-op tree/title mutation, split or missing undo, lost subtrees, stale session unlock/finalization, autosave while running, or Generate/topic-form regression. Governing invariant: refusal and pre-op completion leave state unchanged; collapsed expansion precedes the first op inside one active-token History group; all session ops use the reducer; keep-all closes an empty group with only its notice; autosave runs only after session end. Selected risk packs: invariant-state, concurrency/shared session ordering, destructive undo/redo integrity, autosave/legacy compatibility. Sibling surfaces: `ai-session.ts` as the sole active-token/AI-group/shared-generating-lock/receive/end/Stop/invalidate owner, Grow-only validation/input/first-op/keep-all in `grow.ts`, editor-store actions/selectors/editing guards, map reducer/History, `grow-notice.ts`, fake `AiSource`, autosave and `src/components/editor/TopicForm.test.tsx`. Evidence floor: every named fake-source scenario plus the complete ordered refusal matrix before group/source, exact four-action GrowInput and appended IDs/order, cross-mode lock refusal, exact subtree/ID undo-redo, real TopicForm session behavior, no save during stream and one settled save after end, related editor/full per-file coverage, typecheck/boundaries. Non-goals: failure paths 5.6, menu/shortcut 5.7, e2e 5.8, provider/route changes, paid keys and any second session token/group/finalizer/`growing` flag.
  - the refusals, all before group creation or source invocation, while `ai-session.ts` remains the sole session token/lock/group/finalization owner and `grow.ts` supplies only Grow-specific validation, input, first-op expansion and keep-all behavior;
  - applying the streamed ops;
  - expanding a collapsed target on the first op;
  - one undo group;
  - the keep-all notice with no History entry;
  - the shared lock, including active-Generate→Grow and active-Grow→Generate refusal with zero additional requests or state changes;
  - not offering the topic form while a session runs.
  - Verify (unit, fake `AiSource`):
    - node-grow "Expand appends", "Examples appends", "Reframe replaces", "Condense keeps subtrees", "Collapsed target", "Undo reframe", "Undo condense", "Keep-all", "Edit refused during Grow", "Second Grow refused", both cross-mode refusals and "Saved after completion" (autosave observed). Across all four action tests assert exact `GrowInput` (`action`, `targetId`, `title`, current forest), one grow call, and exact appended IDs/order with unchanged existing subtrees.
    - topic-generation "Grow on an empty root" in the real `TopicForm.test.tsx` with the real store and fake Grow source: before the first op the input is read-only and Generate is absent; after the first child the form disappears.
    - Keep 5.3's pending-cleanup race proof binding on the generalized shared-token path; do not add 5.6 failure cases or duplicate session machinery to make the tests pass.
- [ ] 5.6 Add the Grow session failure paths (design D9).
  - Verify (unit, fake `AiSource`): node-grow "Failure before the first op", "Mid-stream error", "Stop after the first op", "Leaving during Grow" (unmount), "Reducer rejection", "Refusal", "Quota exceeded", "Map too large", "User provider error", "AI unavailable on a populated map" and "Grow timeout".
- [ ] 5.7 Register the `AI 生长` submenu and the Ctrl/Cmd+Enter shortcut (design D10).
  - Update `menu.test.ts` and `e2e/context-menu.spec.ts` to nine items, including the 480 px viewport-fit check.
  - Docs: README Known Limitations, where "只支持在空导图上从一个主题生成，不支持展开" is rewritten for Grow.
  - Verify (unit): node-grow "Submenu on a leaf", "Submenu on the primary root", "Multi-node selection", "AI unavailable", "Shortcut on one node", "Shortcut while editing" and "Shortcut with two nodes selected".
  - Verify (e2e): canvas-editing "Menu on the primary root" via `pnpm verify-ui "Menu on the primary root"`, with a screenshot and zero console errors.
- [ ] 5.8 Add the mock e2e Grow walk.
  - The walk covers menu → 展开 → undo, shortcut → 展开, 换个角度 and 精简 on `mock:keep-all`.
  - Screenshots go to `.run/ui-evidence/`, with zero console errors.
  - Verify (e2e):
    - node-grow "Floating root", "Expand appends", "Reframe replaces", "Keep-all", "Shortcut on one node" and "Leaving during Grow".
    - Undo after 展开 restores the map.

Suggested fixture level: expanded - 5.3 rewires the shared session lock, group and revert that carry the "one AI session is one undo unit" invariant. 5.5 and 5.6 add destructive ops (`replace_children`, `delete_node`) whose undo and revert must restore removed subtrees exactly.
Minimal mergeable slice: 5.1 - the rename is mechanical and green alone. 5.2 and 5.3 each build on it independently. 5.4 is pure. 5.5 to 5.8 build on these.

## 6. Live acceptance

- [ ] 6.1 Extend the platform live spec `e2e/ai-live.spec.ts` (design D11).
  - After the generation, it runs 展开 once on the first first-level node, with its own wait budget inside 120 s.
  - Implement decision 0049 in every rule source, each of which then states one generation plus one 展开:
    - AGENTS: the Daily commands row, Important Development Note 5, the verification matrix row and the "What agents may not do" bullet;
    - the CONTEXT forbidden-logic row;
    - `constraints.yaml`;
    - the spec's header comment and guard message;
    - a cross-link from decision 0002's Consequences.
  - Verify:
    - (rehearsal) `AI_PROVIDER=mock pnpm e2e:live` passes, including the 展开 step.
    - The default `pnpm e2e` still collects no live spec and reports no skipped test (ai-live-acceptance "Default e2e").
    - `grep -rn "one test + one generation" AGENTS.md CONTEXT.md constraints.yaml e2e/ decisions/implemented/` finds nothing outside decision 0039's own history.
    - `pnpm test:guardrails` and `pnpm docs:check` pass.
- [ ] 6.2 Owner acceptance gate, not an agent issue. The owner runs `pnpm e2e:live` twice against dmxapi with `deepseek-v4.1-flash-1017`: once with `AI_PROVIDER=openai-compatible` and once with `AI_PROVIDER=anthropic`. Each run is one generation plus one 展开.
  - Verify: ai-live-acceptance "Live run over the OpenAI-compatible protocol" and "Live run with the platform default" pass. The first-node, completion and 展开 timings are recorded in the Epic.

Suggested fixture level: expanded - gate integrity (`AGENTS.md`, `constraints.yaml`, the e2e live configuration) and the only path that spends a real key.
Minimal mergeable slice: 6.1 - the spec and rule-source change can be proven by the keyless rehearsal. 6.2 is evidence only.

## 7. Decisions and documentation

- [x] 7.1 Add the proposed decision records and the vocabulary.
  - Fixture triage (#452): issue type `feature`; fixture level `none`; upstream suggested `none` (agree); blast radius is misleading M4 vocabulary and decision contracts, with no runtime behavior. Design is omitted at this level. Evidence floor: `pnpm decisions:check` and `pnpm docs:check` each exit 0, plus the explicit supersession and terminology content checks below.
  - Risk packs: Public API / CLI / script entry — not selected, docs only; Config / project setup — not selected, no runtime configuration changes; File IO / path safety / overwrite — not selected, no runtime file IO; Schema / columns / units / field names — not selected, no schema or migration changes; Auth / permissions / secrets — not selected, the real-key and quota rules are prose only and no key is read or used; Concurrency / shared state / ordering — not selected, no runtime state; Resource limits / large input / discovery — not selected, no runtime input; Legacy compatibility / examples — selected, 0049 must preserve 0044's user-provider live run and 0039's implemented rule until 6.1; Release / packaging / dependency compatibility — not selected, no dependencies or packaging; Error handling / rollback / partial outputs — not selected, quota fail-open is recorded as a proposed decision but not implemented here; Documentation / migration notes — selected, covered by both documentation gates and the content checks below.
  - Records:
    - 0047 (architecture): the Grow protocol, the task port, the whole-map context and the counts as prompt targets. It revises PRD §4 for node-level Grow only, and TECH §5.4.
    - 0048 (feature): the daily quota, including fail-open on ledger failure.
    - 0049 (process): the live run size, amending 0039. At write time, run `grep -rilE 'one generation|live AI|live run' decisions/implemented decisions/proposed` and adjudicate every active record it finds. Cross-link 0049 and 0039 reciprocally; 0039 notes the proposed platform-run amendment without moving zone or changing its current one-generation rule, and 0044's user-provider live run stays unchanged.
  - Vocabulary: the glossary gains **GrowAction** and **AiMode**, its existing **Grow** entry uses the canonical `换个角度`, and CONTEXT closes the AI-mode open term.
  - PRD 0.6:
    - §4: node-level Grow sees the whole map; the chat mode's context stays open.
    - §9: the quota answer.
  - TECH §9: the M4 row drops 上下文裁剪.
  - TECH §10: drop the user-key quota question.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass. Content evidence names the supersession-search result and both reciprocal links; `grep -n '换角度' openspec/glossary.md` returns no match, while the **Grow** and **GrowAction** entries use `换个角度`.
- [ ] 7.2 Move 0047, 0048 and 0049 to `decisions/implemented/` together with the live evidence.
  - Verify:
    - `pnpm decisions:check` and `pnpm docs:check` pass.
    - A grep over `docs/`, `README.md`, `CONTEXT.md` and `AGENTS.md` finds none of `不传整棵树`, `不是整棵树`, `计划在 M4`, `Lands in M4`, `上下文裁剪` and `配额边界`. `grep -rn "one test + one generation" AGENTS.md CONTEXT.md constraints.yaml e2e/ decisions/implemented/` finds nothing outside decision 0039's own history.

Suggested fixture level: none - documentation and decision records only; the checks are the docs and decisions gates.
Minimal mergeable slice: 7.1 - the proposed records and the vocabulary merge alone. 7.2 waits for the live evidence.
