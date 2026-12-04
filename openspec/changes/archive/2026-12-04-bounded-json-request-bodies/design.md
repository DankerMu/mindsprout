# Design

## Context

Maps' PUT contains the sole bounded reader. Generate and `readCredentials` call `request.json()`, so buffering precedes schema checks. Existing compatibility requirements are strict: maps returns `invalid-map` for malformed UTF-8/JSON, generate/auth return `invalid-input`, media/session order stays unchanged, and overflow currently releases rather than cancels the map reader.

## Goals / Non-Goals

**Goals:**

- One implementation for declared-length preflight, actual-byte streaming limits, strict incremental UTF-8 decoding and reader release.
- Caller-selected limits and invalid-body error codes, with no route-side second reader.
- Preserve every existing success/error contract except the additive 413 paths.

**Non-Goals:**

- Login throttling, body-schema redesign, map-limit changes, settings-route implementation, provider/account behavior changes, or stream-cancellation redesign.

## Decisions

### D1. One route-aware bounded reader

`src/app/server/request-body.ts` exports `readBoundedBody(request, maxBytes, invalidBodyError = 'invalid-input')` and `MAX_JSON_BODY_BYTES = 16_384`. It returns decoded text or a Response: 413 `{ error: 'too-large' }` for declared/actual overflow, or 400 with the caller's `invalid-map`/`invalid-input` for malformed UTF-8. The existing maps algorithm moves verbatim in behavior: `Number(content-length)` preflight before body access, `getReader()` only after it passes, cumulative `byteLength`, incremental fatal decoder, final flush, and `finally reader.releaseLock()` without adding cancellation. Empty bodies decode to `''` for existing schema handling. Exactly maxBytes is accepted; maxBytes+1 is rejected, including multibyte/chunk boundaries.

The third parameter preserves observable 400 semantics rather than forcing one error code. Alternatives rejected: header-only checks (chunked bypass), route-local readers (duplication), raw bytes returned to callers (duplicate decoding), and cancellation changes (outside this compatibility slice).

### D2. Route integration preserves order and side-effect boundaries

Maps PUT replaces only its private `readMapBody` with `readBoundedBody(request, 1_048_576, 'invalid-map')`; its 1 MiB suite remains the detailed sibling oracle.

`readCredentials` becomes `Promise<Credentials | Response>`: it returns the bounded-reader Response directly, otherwise parses/validates exactly as before. Register and login return that Response before `registerAccount`/`signInAccount`; 415 remains first, and no account/database/session work occurs on overflow.

Generate reads after `requireJson` and `requireUser`, returns 413 before `aiServiceFor`, then applies the unchanged Zod schema to `JSON.parse(text)` with malformed JSON mapped to `invalid-input` as before. 401 still precedes body access, and 400 schema validation still precedes provider resolution. Provider/log/map work is absent on overflow.

Implementation proceeds in vertical public-interface cycles: shared reader tracer with maps; generate declared then streamed overflow; register/login declared then streamed overflow; exact-limit/UTF-8 regressions; publication/runtime. Do not write one bulk suite followed by bulk production code.

### D3. Sixteen KiB is a compatibility-safe JSON cap

The 16 KiB value is far above valid credentials (64+256 UTF-16 code units plus JSON) and the 200-code-unit topic with ordinary node IDs, while bounding unauthenticated memory use to a small fixed amount. It does not alter field-level limits. Maps remains 1 MiB; later settings routes pass their independent 8192-byte contract to the same function.

### D4. Publication and proof

OpenAPI adds 413 to generate/register/login with the 16 KiB declared/actual semantics; maps documentation is untouched and the byte snapshot matches exactly. TECH §8 records 16 KiB generate/auth and 1 MiB maps. A patch changeset explains the resource protection. Smoke adds one signed-out registration 413 before account creation, with the final construction chosen from actual Hurl behavior rather than a hand-waved header claim. `pnpm duplicate-code`, all maps tests, touched-file coverage and static gates are mandatory.

## Risks / Trade-offs

- Header/body mismatch can make a declared-overflow smoke test server-dependent → use a real oversized payload if Hurl does not expose the early path reliably.
- Third error-code parameter can be misused → restrict it to the two existing literals and test maps/generate/auth responses.
- Shared edits can regress maps' detailed streaming behavior → run the entire maps route suite after every refactor, not only new helper tests.

## Migration Plan

Land shared reader and route/test cutovers atomically, then OpenAPI/snapshot/docs/changeset and real smoke. Roll back by reverting the PR; no persisted state or deployment migration exists.
