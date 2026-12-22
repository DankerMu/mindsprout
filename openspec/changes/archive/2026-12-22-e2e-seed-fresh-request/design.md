# Design: e2e-seed-fresh-request

## Context

The mechanism and the fix are established by #892 (`openspec/changes/provider-settings-econnreset/`). This design settles where the shared fix lives, what it costs, and which other calls it must cover.

Governing invariant: no e2e request sent as the signed-in page through a shared helper reuses an idle keep-alive socket of the page's request context, so none can meet the e2e server's idle close; and no remaining direct `page.request` reuse is pushed by this change to an idle of 1.5 s or more.

Sibling surfaces:

- `e2e/support/seed.ts:14` `seedRecords`, `:25` `readRecord`, `:34` `readRoots`: moved to the helper (`readRoots` through `readRecord`).
- `e2e/provider-settings.spec.ts:171-183`, the #892 inline reader: replaced by the helper.
- `e2e/ai-live-user-provider.spec.ts:190`, the cleanup read: moved to the helper.
- `e2e/chat-panel.spec.ts:133` `storedEntries`, `e2e/map-library.spec.ts:211` `storedKinds`, `e2e/account-auth.spec.ts:198,598,713`: direct calls this change pushed past 1.5 s idle; moved to the helper (D4 Result).
- `e2e/account-admin.spec.ts:374,396` (`adminPage`, `e2e/support/session.ts:39-53`, and `page.request`): already past 1.5 s on `main`; follow-up issue (D4 Result).
- `e2e/support/session.ts:28-35`, the auto fixture's register: unchanged. It is the context's first request, and it is now often the previous use that a direct call reuses after.
- `e2e/ai-live.spec.ts:226` `stored`: out of scope (proposal, Impact).
- Contexts without the page's session, unchanged: `e2e/global-setup.ts:12`, `e2e/account-admin.spec.ts:20,265,340`, `e2e/narrow-pages.spec.ts:103`, `e2e/account-auth.spec.ts:159`.

## Decisions

### D1. One helper in `e2e/support/seed.ts`

```ts
export async function withFreshRequest<T>(
  page: Page,
  run: (context: APIRequestContext) => Promise<T>,
): Promise<T>;
```

The callback is named `run`: a parameter named `use` trips the react-hooks lint rule, and the rule is not disabled. The helper lives in `seed.ts`, the module the issue names and whose header already says its requests share the signed-in page's cookies. `seedRecords`, `readRecord`, `provider-settings.spec.ts` and `ai-live-user-provider.spec.ts` call it. There is no second implementation.

Alternatives rejected:

- `maxRetries: 1` on idempotent GETs. It hides a real server reset and does not cover the `seedRecords` PUT, which reuses after about 2.2 s idle (#896).
- A Playwright fixture. It would not reach `readRecord(page, …)`'s 96 call sites without changing every signature.

### D2. `baseURL` and the request factory

`request` is imported from `@playwright/test`. It is the same factory as the `playwright.request` fixture, so the helpers need no extra fixture argument. `baseURL` is read from `test.info().project.use.baseURL`, and the helper throws `Missing Playwright baseURL` when it is undefined, as `adminPage` does. No spec overrides `baseURL` with `test.use`, so this equals the page's base URL. The helpers are called only inside tests and hooks, where `test.info()` is defined. A call outside a test fails loudly and does not guess.

### D3. Session copy and lifecycle

The context is built with `storageState: { cookies: await page.context().cookies(), origins: [] }`, not with `page.context().storageState()`. In playwright-core 1.64.1, `storageState()` also runs a script in every open page of the origin to collect local storage. When that fails, for example mid-navigation or with a `beforeunload` dialog open (the polled `readRecord` at `e2e/leave-confirmation.spec.ts:182`), it opens a hidden page to visit the origin (`lib/coreBundle.js:53383-53418`). The API requests need only the cookies. `cookies()` reads the cookie jar and touches no page. The #892 reader at `provider-settings.spec.ts:171` moves to the same form.

The copy is taken when the call starts, so the fresh context sends the current session. It does not write cookies back, so a cookie the server set on these responses would be lost. `/api/maps/*` and `/api/settings/provider` set no cookie; only login, register and logout do (`src/app/server/account-services.ts:166-190`, nothing in `src/proxy.ts`). `requireUser` accepts a request without the binding header (`:161`). The copy lives in the test process's memory only. The context is disposed in `finally`, so it is also disposed when a status check throws. `readRecord` reads the JSON body before dispose.

### D4. `storedEntries` and the remaining direct calls

The rule: a helper whose callers can sit anywhere in a test goes through `withFreshRequest`. A direct call stays on `page.request` when its measured idle stays below 1.5 s, which is 6.0 s divided by the 3.38 maximum CI ratio, with margin.

The fix changes the inputs. Once `seedRecords` and `readRecord` leave `page.request`, a direct `page.request` call's previous use on that agent is earlier, often the fixture's register, so its idle grows. The #892 numbers for the direct calls are therefore stale. Task 1.4 re-measures with `gap-hook.mjs` over a full `pnpm e2e`.

- `storedEntries` (`chat-panel.spec.ts:133`): its callers are `:453-454`, inside `expect.poll` (intervals of at most 1 s between polls). Before the fix its idle was 4.8–5.3 ms because the test's `seedRecords` used the same agent just before. After the fix its first call follows the fixture's register, so it is the first candidate for exposure. If the re-measurement shows its first call idle at 1.5 s or more, it moves to the helper. Otherwise it stays, and the PR records the measured idle.
- Any other remaining reuse idle for 1.5 s or more on the fixed code:
  - if it was below 1.5 s on main (this change pushed it there), it moves to the helper; if it cannot, the PR stops and does not merge;
  - if it was already at 1.5 s or more on main (none in the #892 measurement), it is reported as a follow-up issue.
- Task 1.4 writes the measured first-call idle of `storedEntries` and the final decision into this section, under "Result".
- Fresh contexts serve one helper call each. Their internal reuse (several PUTs of one `seedRecords`) idles for milliseconds.

Result: measured locally under heavy unrelated machine load (load average 18–36; a full run took 2.6–3.2 min against 1.9 min in #892), with `gap-hook.mjs` over one full `pnpm e2e` each on `main`, on the fixed helpers and on the final code.

- `storedEntries`: on `main` its first call idled 9.3 ms (`chat-panel.spec.ts:432`). With only the helpers fixed it idled 3091.7 ms, so it moved to `withFreshRequest`.
- Four other direct calls went from below 1.5 s on `main` to 1.5 s or more, so they moved to `withFreshRequest` too (line numbers as on `main`):
  - `map-library.spec.ts:211` `storedKinds`: 18.7 ms to 2411.5 ms.
  - `account-auth.spec.ts:598` and `:713`, the `GET /api/maps` reads on `loginPage`: at most 8.6 ms to between 3399.5 and 5961.3 ms. Both now read through a local `mapList`.
  - `account-auth.spec.ts:198`, the `route.fetch` of the `/` route shell: 1429.6 ms to 2039.5 ms. Most of that rise was run-to-run noise (#892 measured 780.5 ms), but the call still counts as pushed, because its previous use changed from the seed PUT to the register. It now sends `reader.fetch(route.request(), …)` and fulfils the route inside the helper.
- On the final code, the only reuses idle for 1.5 s or more are in `account-admin.spec.ts:331` (`page.request` `GET /api/auth/session` at `:396`, and `adminPage` `GET /api/admin/users` at `:374`). They were already at 1.5 s or more on `main` (2376.5, 2243.7 and 1522.8 ms) and use no seed helper, so this change did not push them. They go to the follow-up issue #902; #892 measured them at 894–1250 ms.

### D5. Cost

Each helper call adds one `cookies()` round trip and one TCP connect. There are about 174 call sites, and polled reads (`m2-acceptance.spec.ts:162`, `chat-panel.spec.ts:184,276,326,377,401,490`) pay it on every poll. A poll interval is 100–1000 ms; a local fresh context costs a few ms. Task 1.5 records the full-suite duration before and after the change, 3 rounds each. If the after median exceeds the before median by more than 5 %, the PR stops for a decision and does not merge.

## Risks

- A spec that relies on `page.request` cookie write-back through these helpers would break. D3 shows none can: these routes set no cookie.
- `storageState()` side effects on open pages are avoided by D3's cookie copy.
- The live-user spec cannot be run with a paid key here. Its mock rehearsal (`AI_PROVIDER=mock` with placeholder values for the three variables) runs the changed `:190` path against the mock provider.
