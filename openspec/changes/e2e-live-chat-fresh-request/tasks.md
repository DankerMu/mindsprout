## 1. The platform live spec's stored-history reader through a fresh context

Risk packs:

- Concurrency / ordering — selected: the reuse of an idle keep-alive socket at the server's idle close; covered by moving the reader to `withFreshRequest`, which #896's edge sweep proved, and by the structural check of 1.1.
- Legacy compatibility — selected: the spec's assertions, poll timeout and stdout are unchanged; covered by the rehearsal and by the removed-`expect` diff check of 1.1.
- Auth — selected: the read must carry the signed-in page's session. The structural check is that the diff passes `page`, the test's signed-in page. A wrong session would get a 404 or 401 and fail the `200` assertion.
- Not selected:
  - Public API, Schema: no route, payload or type changes.
  - File IO: the screenshot path is unchanged (checked in 1.1).
  - Resource limits: the #896 helper disposes every context, also on a throw (proven in #896). Each poll opens one context, and a walk polls a few times within 15 s.
  - Error handling: the failures stay `expect` failures inside the callback; the helper rethrows after dispose.
  - Release, Docs: nothing user-visible or documented changes.
  - Config: `playwright.config.ts` and `scripts/e2e-server.mjs` are unchanged (checked in 1.1).
  - Billing: the paid run is not part of this change; only the keyless rehearsal runs (decision 0039).

- [x] 1.1 Move the `stored` reader to `withFreshRequest(page, …)`. Verify:
  - `AI_PROVIDER=mock pnpm e2e:live` → exit 0, `1 passed`, and stdout has `provider: mock … (rehearsal, not real-key evidence)` and a `chat stored:` line. The process-env `AI_PROVIDER=mock` wins over `.env` in the runner, the e2e server and `next dev`, so no request reaches a real provider (decision 0039). The evidence is the command line with its prefix plus that stdout line;
  - `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check` pass;
  - structural: `grep -n "page\.request\." e2e/ai-live.spec.ts` prints nothing (on `origin/main` it prints `:226`);
  - no second implementation: `git grep -nE "storageState|request\.newContext|\.cookies\(\)" -- e2e` prints no line that `origin/main` does not;
  - assertions kept: every line printed by `git diff origin/main -- e2e/ai-live.spec.ts | grep -E '^-.*expect[.(]'` comes back unchanged as a `+` line, or differs only in indentation. The PR quotes them;
  - poll kept: `grep -c "expect.poll(async () => (await stored()).length, { timeout: 15_000 }).toBeGreaterThan(0)" e2e/ai-live.spec.ts` → 1;
  - `grep -c "ai-live-chat.png" e2e/ai-live.spec.ts` → 1;
  - `git diff --exit-code origin/main -- playwright.config.ts scripts/e2e-server.mjs` → 0;
  - optional: if the owner runs the paid `pnpm e2e:live` later, its output goes on the PR (no agent runs it).
