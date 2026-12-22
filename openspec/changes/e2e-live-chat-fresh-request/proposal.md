## Why

Issue #900, a follow-up of #896. The platform live spec `e2e/ai-live.spec.ts` reads the stored chat history through an inline `stored` reader (`:225-229`). The reader calls `page.request.get('/api/maps/${mapId}/chat')`, first in `expect.poll` (`:230`) and then once more (`:231`). It is the only `page.request` call in the spec. That agent was last used by the fixture's register (`e2e/support/session.ts:28-35`), before the whole walk. The mechanism is the one #892 reproduced: a keep-alive reuse within about ±2 ms of the e2e server's 6 s idle close fails with `read ECONNRESET` or `socket hang up`. The spec runs only under `pnpm e2e:live`, where a reset costs a paid rerun (decision 0039). Its sibling `e2e/ai-live-user-provider.spec.ts:190` moved to `withFreshRequest` in #896.

## What Changes

- The `stored` reader sends its GET through `withFreshRequest(page, …)` (`e2e/support/seed.ts`, #896). The status check and the JSON parse stay inside the callback, before dispose.
- Every assertion, the poll timeout and the stdout lines are unchanged.

## Fixture

```text
Issue type: test (latent e2e flake, live spec)
Fixture level: compact
Upstream suggested level: compact (agree: #900 says S, compact). One spec file changes and the shared helper is unchanged. The concurrency, auth and legacy-compatibility packs are selected, but no expanded trigger is hit: the timing is a test client's socket reuse against the e2e server, not product concurrency; no product auth code changes, and the cookie copy lives only in the test process; the legacy surface is one test's own assertions
Blast radius: the owner's paid `pnpm e2e:live` run; a reset there costs a rerun. Money is touched only through one GET after the fourth AI request, and the spec's AI request list (`:315-320`) stays pinned
Selected risk packs: see tasks.md
Evidence floor: the keyless mock rehearsal `AI_PROVIDER=mock pnpm e2e:live` passes; lint, typecheck and fmt pass; no direct page.request call is left in the spec
```

- `design.md` is omitted (compact).
- Must preserve:
  - the assertions of `:227` (200), `:230` (more than 0 entries within 15 s), `:232` (`toHaveLength(1)`), `:233-235` (a `turn` with `status` `completed`) and `:236-237` (assistant text or changes);
  - the `chat stored:` stdout line, the `provider:` line and the screenshot `ai-live-chat.png`;
  - no paid run: the rehearsal is mock-only (decision 0039).

## Impact

`e2e/ai-live.spec.ts` only. No product code, decision record or changeset (test harness, exempt). The rehearsal proves the walk still works. It cannot prove that the race is gone; #896's edge sweep covers that for the helper.
