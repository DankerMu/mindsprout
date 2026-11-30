# Proposal: provider-test-transport

Issue type: refactor (test-side canonicality debt)
Fixture level: compact
Upstream suggested level: absent. Compact: the only files touched are the three provider adapter unit tests (`src/contexts/ai/infrastructure/providers/{anthropic,openai-compatible,mock}.test.ts`), one new shared test module, `tests/support/provider-transport.ts`, and the `call` import in `tests/support/provider-contract.ts`. Nothing changes in production code, gate configuration, `package.json` or `jscpd.json`.
Blast radius: the provider adapter unit evidence for the Critical Path `src/contexts/ai/infrastructure/providers/`. If the shared transport changes semantics, for example by recording the URL differently, releasing `waiting` at a different moment, or throwing on a missing turn in another way, every adapter's evidence can drift quietly while the suite stays green.

Selected risk packs:

- **Test evidence integrity:** every adapter test keeps its case count and expected values. Only call sites change, and only to match the new helper signatures. This is proven by these comparisons, before and after:
  - the `vitest --reporter=verbose` case list for the three files;
  - per-file coverage for `providers/*.ts`.
- **Legacy / canonicality:** each helper gets exactly one definition. This is proven by the issue's grep.
- **Not selected:** Public API, Schema, Auth, Config, File IO, Concurrency, Resource limits, Release, Docs. No product, configuration or gate surface changes.

Governing invariant: the provider adapter tests drive each adapter through one shared, injected fetch transport and one shared drain helper. Whatever adapter-specific part remains lives in each test file: the `Reply` shape, `respond`, the body builders and the SSE/event builders.

Interface: `tests/support/provider-transport.ts` exports exactly the items below. Any other helper is module-private, because knip's `pnpm dead-code` flags an unused export.

1. `counterIds(prefix)`: verbatim from today's three copies.
2. `attempt(ops)`: drains an attempt and returns `{ emitted, error }`, verbatim. It keeps the mock copy's one-line comment.
3. `interface SentRequest { url: URL; headers; body; text; signal }`. `url` is a `URL`, as in the Anthropic copy. `recorded(input, init)` is module-private, because only `transport` calls it.
   - In `openai-compatible.test.ts`, two assertions change to `url.href` with the same expected value:
     - `expect(url).toBe(\`${BASE_URL}/chat/completions\`)`at`:294`;
     - `expect(url).not.toContain(API_KEY)` at `:311`.
   - `:311` must change. With a `URL`, Vitest's `toContain` iterates the value, which gives `[]`, so the assertion would pass vacuously and typecheck would not catch it.
   - OpenAI-compatible adds `import type { SentRequest }`, which it uses at `:402`.
4. `transport<Reply>(reply: (turn) => Reply, respond: (answer: Reply, signal, started) => Response)`. It returns `{ fetch, sent, waiting }`, with the same body as today.
   - The comment states the shared contract: it records each request, answers turn n with `respond(reply(n), …)`, and resolves `waiting` when `respond` calls `started`.
   - The OpenAI-compatible note on abort (the SDK's own read cancel) moves to a comment beside that file's `respond`.
5. `sequence<Reply>(turns, respond)`: the same body and the same `turn N has no fixture` error.
6. `sentAt(sent: readonly SentRequest[], turn)`: the same body and the same `turn N was not requested` error. The Anthropic call sites pass `wire.sent`.
7. `request(topic, signal?)` → `{ topic, rootId: ROOT_ID, signal }`, with `ROOT_ID = 'primary-root'` exported beside it.
   - Only `mock.test.ts` imports `ROOT_ID`. It still uses it outside `request`.
   - In Anthropic and OpenAI-compatible, `ROOT_ID` was used only inside the deleted `request`, so their local copies are deleted. Importing it there would trip `noUnusedLocals`.
   - Anthropic and OpenAI-compatible call `request(TOPIC, …)`. Their local `TOPIC` stays, because their wire assertions use it. The mock call sites are unchanged.
   - This deviates from the issue's suggested `request(topic, rootId, signal?)`. Every caller in scope uses `primary-root`, and the mock callers pass `(topic, signal)`, so a `rootId` parameter would only add churn.
8. `interface ToolCall { parentId; children: { id; text }[] }` and `call(parentId, ...ids): ToolCall`. Today's three copies, in `anthropic.test.ts:51`, `openai-compatible.test.ts:53` and `tests/support/provider-contract.ts:34`, are structurally and verbatim identical. Anthropic and OpenAI-compatible delete their local `interface Call` and `call` and use `ToolCall`. `provider-contract.ts` deletes its own `ToolCall` and `call` and imports both.

Decided out of the shared set; the PR states the same reasons:

- `provider-contract.ts` `request` stays. The shared `request` hard-codes `primary-root`, while the contract suite's root is `contract-root`, and it asserts that root (`:131`).
- `provider-contract.ts` `collect` stays. It lets an error throw, so the contract case fails at once. `attempt` returns the error for the case to assert on. These are different semantics.
- `src/contexts/ai/application/generate.test.ts` `attempt` is not a copy. It shares the name, but it builds a fake `Attempt` generator from a list of ops, while the shared `attempt` drains a stream.
- `src/contexts/ai/application/turn-loop.test.ts` `collect` is a verbatim copy of the contract's `collect`. It is out of scope: it is an application-layer test, outside the provider adapter tests the issue names. The PR lists it as a remaining copy.

Must preserve:

- The case count and every expected value in the three adapter test files and in `provider-contract.ts`. That includes the Anthropic URL assertions (`url.origin + url.pathname`, `url.href`) and the OpenAI-compatible URL string values.
- When `waiting` resolves, and the `respond` → `started` wiring of stalled and open turns.
- The fixture-error messages of `sequence` and `sentAt`.
- `describeProviderContract` and its harnesses, other than the `call`/`ToolCall` import.
- No real key and no network. The transport stays the injected `fetch` (decision 0039).

Not in this change:

- Widening jscpd to test code. That is a gate change needing its own decision record; the issue lists it as a follow-up.
- Any wire-specific helper.

Deviations from the issue's acceptance criteria, stated in the PR:

- The definition grep is scoped to the provider adapter tests and `tests/support/`. Run over all of `src tests`, it also hits `generate.test.ts:57` `attempt`, which is a same-named, different helper (see above).
- The diff also contains this change's `openspec/` files, as every subagent-workflow PR does.
- `request` has the signature in interface item 7.

Diff size: about 450–530 lines counted by `scripts/check-diff-size.sh` (numstat), over the 400 limit.

- Splitting it per file would leave two `transport` copies alive during the transition, which AGENTS.md forbids ("No parallel implementations as a transition").
- So the PR carries the `diff-limit-exempt` label with that justification, and quotes the measured `check-diff-size.sh` output.

Evidence floor:

- **Definition grep:** both greps are scoped to test code, because production `mock.ts` (`function call`) and `openai-compatible.ts` (`interface ToolCall`) have their own, unrelated definitions.
  - `grep -nE "function (counterIds|attempt|transport|sequence|sentAt|request|recorded|call)\b" src/contexts/ai/infrastructure/providers/*.test.ts tests/support/*.ts` hits every definition in `tests/support/provider-transport.ts`, plus `function request` in `tests/support/provider-contract.ts` (kept, see above), and nothing else.
  - `grep -nE "interface (SentRequest|ToolCall|Call)\b" src/contexts/ai/infrastructure/providers/*.test.ts tests/support/*.ts` hits only `tests/support/provider-transport.ts`.
- **Case lists:** run `pnpm exec vitest run --reporter=verbose` on the three adapter files before and after. The case lists are identical, and the totals pass.
- **Expected values:** `git diff -U0 origin/main -- src/contexts/ai/infrastructure/providers tests/support/provider-contract.ts | grep -E '^[-+].*expect\('` shows only these changes:
  - the two OpenAI-compatible `url` → `url.href` changes from interface item 3;
  - the six Anthropic `expect(` lines whose `sentAt(wire, n)` becomes `sentAt(wire.sent, n)`, `result.wire.sent` at `:664` included (today `:531`, `:545`, `:629`, `:664`, `:679`, `:736`);
  - prettier re-wraps whose expected value is textually unchanged.

  The PR lists each one.

- **Coverage:** the full `pnpm test:unit` passes, and the per-file coverage rows for `src/contexts/ai/infrastructure/providers/*.ts` are equal before and after. Both tables are in the PR. Only the full run gives per-file numbers, because a three-file `--coverage` run fails other files' thresholds.
- **Bite proof 1:** temporarily make the shared `recorded` record a wrong URL path. The URL assertions in both adapter files then fail. Revert it.
- **Bite proof 2:** temporarily make the shared `recorded` append the request's credential header value to the URL. The no-key-in-URL assertions then fail at both `anthropic.test.ts:432` and `openai-compatible.test.ts:311`. Revert it, and confirm with `git diff` that neither mutation remains.
- **Bite proof 3:** `turn N has no fixture` is thrown inside the injected `fetch`, and each adapter wraps it into its own fixed-text `ProviderTransportError`. So a dropped turn is observed through that error, not through the text. Cases that only count `sent` stay green, so the proof uses these cases:
  - Anthropic `:459`: drop `NATURAL_TURN`. The assertion at `:463` fails with `Claude request failed`.
  - OpenAI-compatible `:267`: drop its only turn. The assertion at `:271` fails with `OpenAI-compatible request failed`.

  Revert both. The new module's diff shows the error texts themselves unchanged (Must preserve).

- **Checks:** these all pass: `pnpm typecheck`, `pnpm lint`, `pnpm dead-code`, `pnpm boundaries`, `pnpm fmt:check`, and `openspec validate provider-test-transport --strict --no-interactive`. `pnpm duplicate-code` also passes, but it does not scan test code, so it proves nothing here.
- **Diff scope:** the diff touches only the three adapter `*.test.ts` files, `tests/support/provider-transport.ts`, `tests/support/provider-contract.ts` (the `call`/`ToolCall` import) and this change's `openspec/` files.

## Why

Issue #328. Three provider adapter tests each carry the same generic helpers:

- `counterIds` and `attempt` have three copies each;
- `transport`, `sequence`, `request` and `sentAt` have two copies each.

That breaks Code Canonicality. jscpd ignores `*.test.*`, so no gate sees it, and the next adapter would copy it again. A semantic tweak to the transport would also have to be made in each copy, or the adapters' evidence would quietly diverge.

## What Changes

A new `tests/support/provider-transport.ts` holds the generic helpers. The three adapter tests and the provider contract import them and delete their local copies. `transport` and `sequence` are parameterised by each adapter's `respond`.

## Impact

Tests only. No production code, no decision record (mechanical test refactor) and no changeset. Closes #328.
