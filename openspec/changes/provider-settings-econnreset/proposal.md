# Proposal: provider-settings-econnreset

```text
Issue type: test (flaky e2e)
Fixture level: compact
Upstream suggested level: absent (issue-scribe issue, S, needs-triage). Compact: the fix is expected in e2e code only (one spec or one e2e helper); no product code, no gate or config edit. The concurrency trigger is not hit: the timing in question is a test client's socket reuse against the e2e server, not product concurrency. If the diagnosis lands the fix in `playwright.config.ts`, a shared e2e fixture used by every spec, `scripts/e2e-server.mjs`, or one e2e helper adopted by the ~26 late `page.request` / `context.request` call sites (item 4), the level is raised to expanded (design.md added, fixture re-reviewed) before implementation goes on.
Blast radius: the required "E2E (Playwright)" job; an intermittent red tempts reruns or weaker assertions.
Selected risk packs: Concurrency / ordering; Error handling (see tasks.md)
Evidence floor: a deterministic local reproduction (or server-side evidence) naming the mechanism; red before the fix, green after; --repeat-each 20 and 3 full pnpm e2e rounds clean; required CI E2E green on first attempt
```

`design.md` is omitted (compact); if the level is raised, it is added before implementation.

## Why

Issue #892. The required "E2E (Playwright)" job failed once on PR #891 (run 50877043421), unrelated to that PR: `e2e/provider-settings.spec.ts:149` `Save, test and clear` threw `apiRequestContext.get: read ECONNRESET` at `:171` (`page.request.get('/api/settings/provider')`). That `APIRequestContext` had last been used about 6.0 s earlier, when the fixture registered the user. The server was serving normally: it answered the browser's DELETE 90 ms before, and the remaining 428 tests passed. Two candidates are named in the issue:

- A: the client reuses an idle keep-alive socket at the moment the server closes it;
- B: a server-side reset.

The issue doubted A's timing, and the sources resolve the doubt:

- Playwright 1.64.1 builds its agent as `new http.Agent({ keepAlive: true })` with no `timeout` (`playwright-core/lib/coreBundle.js`, `_ensureAgent`). Node's `Agent.keepSocketAlive` applies the server's `Keep-Alive: timeout=5` hint only when it is below the agent's own timeout, which is 0 here. So the client keeps the idle socket until the server closes it.
- The server closes an idle socket at `keepAliveTimeout + keepAliveTimeoutBuffer` = 5000 + 1000 = 6000 ms (the buffer exists since Node 22.19.0; CI runs 22.23.4, local 24.13.1).
- The observed idle was about 6.0 s (register response ended about 19:21:36.077, the GET started 19:21:42.097). That is the server's close edge, so A is reachable. The local reproduction shows A reachable at the edge; the CI idle measured about 6020 ms by trace timestamps, so attributing that one CI event to A also assumes event-loop lag under load moved the close edge, which was not measured.

Deadline 2027-01-04 (14-day flaky rule).

## What Changes

The work is diagnosis first, because the mechanism is not established and the two candidates call for different fixes. A retry would hide B.

1. **Diagnose (task 1.1).** A minimal local reproduction against the e2e server (scratch code under the scratchpad or a temporary spec, removed before the PR unless it becomes 1.2's guard):
   - **Observation means:** client-side socket `end`/`close` timestamps, or `NODE_DEBUG=net,http` in the environment (the server child inherits `process.env`; its stderr is piped). `DEBUG=pw:webserver` shows server output if wanted. `playwright.config.ts` is not edited, and Next's request log is not evidence of who closed a socket.
   - **Measure first:** the server's idle-close time after one response (client socket close timestamp minus the end of the first response).
   - **Sweep:** idle times in 1–2 ms steps across about ±20 ms of the measured close time, timed from the end of the first response, 20 runs per step.
   - **Controls:** an idle well below the close time (the same socket is reused, OK) and one well above it (a new socket, OK), 20 runs each.
   - **Budget:** at most 2,000 attempts in total and 60 minutes of wall clock.
   - **Record:** `node -v` and `http.Server` `keepAliveTimeoutBuffer` for the runner and the server process. If the run is not on Node 22.23.4 (CI), state that gap.
   - **Expected signatures:** A means resets fall only within milliseconds of the measured close time and never at the controls. B means resets that do not track the idle time.
2. **Guard (task 1.2).** A deterministic red for the diagnosed mechanism, recorded on the unchanged code. Where the mechanism allows, it stays in the suite as a regression guard. If a deterministic red needs a wall-clock idle at the server's timeout edge, which is itself flaky, the PR records the reproduction runs instead and says so.
3. **Fix (task 1.3).** If A: the `:171` read no longer reuses an idle socket. The issue's recommendation is a fresh context, `playwright.request.newContext({ baseURL, storageState: await page.context().storageState() })` disposed after use, which does not hide B. If B or another cause: the fix follows the evidence. A `maxRetries` on the request is allowed only if the evidence shows A and the PR records why a fresh context is worse; it is never used on a non-idempotent request.
4. **Siblings (task 1.4).** The other late `page.request` / `context.request` calls that reuse the fixture's context are assessed by measuring each reuse's idle over a full `pnpm e2e`. Outcome: every reuse idle for 1.5 s or more goes through the shared helper `e2e/support/seed.ts` (`readRecord`, `seedRecords`), which shares the mechanism. A fix there is the "one e2e helper adopted by the call sites" that raises the level, so it moves to #896 (expanded) and is not part of this change. The measured direct `page.request` calls are not exposed. `e2e/ai-live-user-provider.spec.ts:190` runs only under `pnpm e2e:live:user` and was not measured; it is added to #896's scope.
5. **Exit.** If the budget of item 1 (2,000 attempts, 60 minutes) gives no mechanism, the work stops: the PR (if any) says `Refs #892` with the run evidence, the owner is told, and the deadline stays.

## Must preserve

- `:172-173`, the `200` and `{ available: true, settings: null }` assertions, unchanged.
- `playwright.config.ts` global `retries` and timeouts, unchanged; `next dev` as the e2e server (`scripts/e2e-server.mjs`), unchanged.
- `src/app/api/settings/provider/route.ts` semantics, unchanged.
- The mock provider only; no paid key.

## Impact

Tests only. No product code, decision record or changeset.
