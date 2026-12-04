# Tasks

## 1. Shared bounded reader

- [x] 1.1 Add `src/app/server/request-body.ts` with paired public-interface tests and migrate maps PUT to it; verify declared/actual max+1, exact-limit, strict split UTF-8, reader release, route-specific 400 codes and the complete existing maps 1 MiB suite in vertical RED→GREEN cycles.

## 2. Generate and authentication cutover

- [x] 2.1 Migrate generate to the shared 16 KiB reader with real-handler tests for declared and chunked 413 before provider resolution/work, exact-limit 400, existing 401/415/schema/source/SSE behavior and ≥90% touched-file coverage.
- [x] 2.2 Return bounded-reader Responses from `readCredentials` and short-circuit register/login before account/database/session work; verify each route's declared and chunked 413 plus all existing credential/error tests.
- [x] 2.3 Remove `readMapBody` and every duplicate reader; verify source search finds one implementation and `pnpm duplicate-code` passes.

## 3. Contract and runtime proof

- [x] 3.1 Add generate/register/login OpenAPI 413 responses with a byte-identical reviewed snapshot, TECH §8 limits and a patch changeset; verify `pnpm test:contract`, formatting and docs checks.
- [x] 3.2 Add one signed-out registration smoke 413 and verify real `pnpm dev:bg && pnpm dev:status && pnpm smoke`, then stop the server; run touched-route tests, typecheck, dead-code, boundaries, docs, duplicate-code and scoped static gates.
