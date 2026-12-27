# Architecture discipline — DDD (strict) and TDD (required)

Full clauses relocated from `AGENTS.md ## Architecture Discipline`, which keeps the hard rules and links here.

## Domain-Driven Design

This codebase uses Domain-Driven Design to keep business logic and infrastructure separate. The canonical vocabulary lives in `../../openspec/glossary.md`; bounded-context ownership and invariants in `../../CONTEXT.md`. When a term in conversation conflicts with the glossary, surface the conflict — never introduce a synonym silently. When a term is resolved, update the glossary inline.

### Layering (per bounded context, enforced by `pnpm boundaries`)

| Layer                           | Path                                 | May depend on                               | Forbidden to import                                             |
| ------------------------------- | ------------------------------------ | ------------------------------------------- | --------------------------------------------------------------- |
| Domain                          | `src/contexts/<ctx>/domain/`         | itself, `src/shared`, `zod` (decision 0005) | framework, infra, application                                   |
| Application                     | `src/contexts/<ctx>/application/`    | domain                                      | infrastructure, presentation                                    |
| Infrastructure                  | `src/contexts/<ctx>/infrastructure/` | domain (via ports), application             | presentation                                                    |
| Presentation / composition root | `src/app/`, `src/components/`        | application                                 | infrastructure directly (components), other contexts' internals |

AI provider adapters have a narrower composition boundary: only `src/app/server/ai-services.ts`, tests under `src/app/`, and files inside `src/contexts/ai/infrastructure/providers/` may import that providers directory. Route handlers and tests outside `src/app/` are not exempt; violations report `ai-adapters-only-from-composition`. This separate `src/app` test allowance does not broaden the `domain-is-pure` exemption (decision 0006).

### Bounded contexts

| Context | Path                    | Owns                                                                                  | Anti-corruption layer to                                                                       |
| ------- | ----------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| map     | `src/contexts/map/`     | MindMap, MindNode, TreeOp reducer, undo grouping, layout model                        | ai (consumes TreeOps), export (hands tree snapshots)                                           |
| ai      | `src/contexts/ai/`      | Provider port, adapters, prompt assembly, capability router                           | map (emits TreeOps and reply text)                                                             |
| account | `src/contexts/account/` | identity, user-supplied provider credentials (encrypted), persistence of maps via RLS | map, ai                                                                                        |
| export  | `src/contexts/export/`  | Markdown, OPML and SVG serialisers over its own read model, plus PNG scale            | map only via `acl/map.ts` (read-only). The adapter in `src/components/` rasterises SVG to PNG. |

Contexts never import each other's domain types directly. Translation lives in `src/contexts/<ctx>/acl/<other>.ts`; foreign types do not leak past it.

### Aggregates, repositories, domain services, value objects

- An aggregate has exactly one root entity (`MindMap`; its `roots[0]` is the primary `MindNode`, further roots are floating subtrees — decision 0004). External references go through the root.
- A single transaction touches one aggregate. Cross-aggregate coordination uses domain events (past-tense names: `MapCreated`, `NodesGrown`), dispatched after commit; payloads are additive-only contracts.
- One repository interface per aggregate root, defined in `domain/`, implemented in `infrastructure/persistence/`, injected into application services. Methods are named in domain terms.
- Domain services are stateless, live in `domain/`, and exist only when behaviour fits no entity or value object.
- Value objects are immutable; equality by value. Implemented as readonly objects with constructor validation.
- Significant boundary decisions (splitting an aggregate, why a translation exists) are decision records under `../../decisions/implemented/architecture/`.

## Test-Driven Development (required)

The test is the specification. Write the test before the implementation; if the test cannot be written, the requirement is not yet clear enough to implement.

### Cadence

1. **Red** — the smallest failing test for the next behaviour. Confirm it fails for the right reason.
2. **Green** — the minimum code that passes. No premature generalisation.
3. **Refactor** — names, structure, duplication, tests still green.
4. **Commit** — at green-and-clean points; messages describe behaviour.

Skipping red-first because "the change is small" is exactly when discipline matters most.

### Naming, structure, scope

- Test names are behaviour sentences: `rejects orders with zero quantity`.
- Arrange / act / assert, separated by blank lines. One concept per test.
- Test files mirror source files: `src/foo.ts` → `src/foo.test.ts` (pre-commit guard `scripts/check-test-pairing.sh`).
- Tested: public functions with non-trivial behaviour, every conditional branch, error paths, boundary conditions.
- Not tested: pure pass-through wiring, generated code (migrations, OpenAPI stubs), trivial getters, test scaffolding.

### Component-test tier

- The extension picks the environment; no docblock is needed. `src/**/*.test.ts` runs in the `node` Vitest project with no setup file. `src/**/*.test.tsx` runs in the `dom` project under jsdom, so a component test opts in by being a `.test.tsx` file (`vitest.config.ts` `test.projects`).
- Render and query through `@testing-library/react` (`render`, `screen`, `fireEvent`).
- The `dom` project's setup file `tests/support/dom-shims.ts` installs inert `ResizeObserver`, `matchMedia` and `DOMMatrixReadOnly`/`DOMMatrix` (identity, so React Flow reads zoom 1). Each is installed only when the environment lacks it, and none behaves like a browser. A test that needs real geometry or measurement adds its own per-test setup.
- The same setup file registers Testing Library `cleanup` after each test. Vitest globals are off, so the library's own auto-cleanup never registers.
- It also marks the run as a React act environment (`globalThis.IS_REACT_ACT_ENVIRONMENT = true`). An update triggered outside React, such as an observer callback, a timer or a store write, must be wrapped in `act(...)`; otherwise React logs a "not wrapped in act" error.
- Coverage applies: every `src/**/*.tsx` source is held to the same 90% per-file gate as `.ts`, except the route components exempted in `constraints.yaml` `exemptions`.

### Isolation and flakiness

- No shared mutable state between tests; fresh fixtures; parallel by default; a serial test says why in a comment.
- Database tests use transactions that roll back or a disposable database per suite (`tests/integration/`).
- A flaky test is a bug: quarantine with a `flaky` marker linked to an issue, fix or delete within 14 days.

### Strict enforcement

- No production code without a failing test first. A new `src/**` file without its paired test fails pre-commit.
- Coverage gate 90% per file (`vitest.config.ts`); below it CI fails.
- Mutation testing (`pnpm mutation`, Stryker) runs weekly, on demand and on mutation-configuration PRs via [its workflow](../../.github/workflows/mutation.yml). The [partition policy](../../decisions/implemented/testing/0071-shard-full-mutation.md) requires full completion. Use `mutation-report` for the accepted totals and `mutation-worker-<attempt>-<shard>` for native reports and diagnostics. The reviewer agent reviews survivors.
- Every external boundary (route handler, provider adapter, persistence) has at least one integration test against a real backing service.
- Forbidden: disabling tests to pass CI; `it.skip` without a linked issue and deadline; tests that only assert "no exception"; mocking the system under test.
