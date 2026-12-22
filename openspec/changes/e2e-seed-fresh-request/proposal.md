# Proposal: e2e-seed-fresh-request

```text
Issue type: test (latent e2e flake)
Fixture level: expanded
Upstream suggested level: expanded (issue #896: a shared e2e helper, 40 importing files)
Blast radius: the required "E2E (Playwright)" job; a reset at the server's idle-close edge turns an unrelated PR red and tempts reruns
Selected risk packs: see tasks.md
Evidence floor: the #892 edge sweep pointed at the helper path, 0 resets; a post-fix gap measurement over a full pnpm e2e with no remaining keep-alive reuse idle >= 1.5 s; 3 full pnpm e2e rounds with 0 failures and the duration delta recorded; the live-user rehearsal under the mock provider passes; lint, typecheck, fmt and dead-code pass
```

## Why

Issue #896, a sibling of #892. Playwright 1.64.1 gives every `APIRequestContext` one `http.Agent({ keepAlive: true })` with no timeout, so the client keeps an idle socket until the server closes it. The e2e server (`next dev`, Node ≥ 22.19) closes an idle socket at 5000 + 1000 ms. A request that reuses the socket within about ±2 ms of that edge fails with `read ECONNRESET` or `socket hang up`. #892 reproduced this (13/440 on Node 24, 7/260 on Node 22, resets only at actual idle 5998.5–6001.5 ms) and fixed one call, `e2e/provider-settings.spec.ts:171`, with an inline fresh context.

The #892 gap measurement over a full `pnpm e2e` (1345 requests, 907 socket reuses) found every reuse idle for 1.5 s or more on the `e2e/support/seed.ts` helpers: `seedRecords` (PUT, `:16`) and `readRecord` (GET, `:26`; `readRoots` calls it). The longest was 4727 ms (`e2e/m2-acceptance.spec.ts:386`), against a CI/local per-test duration ratio of median 1.83 and max 3.38 (one CI run). None has failed yet. The window is narrow, but each CI run moves every idle by a different factor, so any run may land one on the edge.

`e2e/ai-live-user-provider.spec.ts:190` reads `/api/settings/provider` on the `page.request` that registered at `:207`, after the whole live generation. It runs only under `pnpm e2e:live:user`, where a reset costs a paid rerun (decision 0039). The #892 review added it to this issue.

## What Changes

- `e2e/support/seed.ts` gains one exported helper, `withFreshRequest(page, run)`, the only implementation of "a request context with the page's session". It builds a context with `request.newContext({ baseURL, storageState: { cookies: await page.context().cookies(), origins: [] } })`, passes it to `run`, and disposes it in `finally` (design D1–D3).
- `seedRecords` and `readRecord` send their requests through it. `readRoots` is covered through `readRecord`. One `seedRecords` call uses one context for all its records.
- `e2e/provider-settings.spec.ts:171-183` drops its inline reader and calls the helper. The test keeps its two assertions, and the fixtures it no longer needs are dropped from its signature.
- `e2e/ai-live-user-provider.spec.ts:190` reads through the helper. Its error messages and the `settings: null` check are unchanged.
- Direct reads that this change pushed to an idle of 1.5 s or more move to the helper too (design D4 Result): `e2e/chat-panel.spec.ts` `storedEntries`, `e2e/map-library.spec.ts` `storedKinds`, and in `e2e/account-auth.spec.ts` the two `GET /api/maps` reads on `loginPage` (through a local `mapList`) and the `route.fetch` of the `/` route shell.
- After the fix, a gap measurement over a full `pnpm e2e` with the #892 `gap-hook.mjs` (scratch, not committed). Moving the helpers off `page.request` makes the remaining direct `page.request` calls idle longer, because their previous use on that agent is now earlier. Every remaining reuse idle for 1.5 s or more goes through the helper, or the design records why not (D4).

## Must preserve

- Every existing assertion and error message in the touched helpers and specs. `seedRecords` still throws `seed: status <n> for key <k>` on a non-204, and `readRecord` still returns `undefined` on 404 and throws `read: status <n> for key <k>` otherwise.
- `playwright.config.ts` (global `retries: 0`, `timeout`), `scripts/e2e-server.mjs` (`next dev`) and the server keep-alive settings, unchanged.
- The contexts that do not carry the page's session stay as they are: registration, warm-up and old-cookie replay at `e2e/global-setup.ts:12`, `e2e/account-admin.spec.ts:20,265,340`, `e2e/narrow-pages.spec.ts:103` and `e2e/account-auth.spec.ts:159`.
- The mock provider only. The live-user spec is exercised by its mock rehearsal, never with a paid key.
- No product code (`src/**`).

## Impact

Tests only (`e2e/**`). No decision record or changeset: test-harness change, exempt.

Out of scope:

- `e2e/ai-live.spec.ts:226` (the platform live spec's `stored` reader) has the same shape. It was not named by #896, it calls no seed helper (so its previous use on the agent stays the fixture's register, whatever this change does), and it is unmeasured. It is reported, not fixed: the orchestrator files a follow-up issue with issue-scribe and the PR names it.
- Global retries, longer timeouts, `next start`, server keep-alive settings.
