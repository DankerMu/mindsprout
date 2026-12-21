# Proposal: signout-interrupt-console-race

```text
Issue type: test (flaky e2e)
Fixture level: compact
Upstream suggested level: absent (issue-scribe issue, S). Compact: only `e2e/account-auth.spec.ts` changes; no product code, no shared helper contract, no gate or config edit. The expanded triggers (auth logic, shared entrypoint) are not touched: the 401 semantics are asserted, not changed. The concurrency trigger is not hit either: the ordering is the test's own event order around a document release; no product concurrency changes.
Blast radius: the required "E2E (Playwright)" job; an intermittent red tempts reruns or weaker assertions.
Selected risk packs: Concurrency / ordering; Error handling (see tasks.md)
Evidence floor: deterministic red before the fix, green after; --repeat-each 20 and 3 full pnpm e2e rounds clean; required CI E2E green on first attempt
```

`design.md` is omitted (compact): one wait in one test, its regression guard, and an assessment of two sibling tests.

## Why

Issue #870. `account-auth: Sign out survives a protected link interrupting login` (`e2e/account-auth.spec.ts:170`) waits only for the two 401 **responses** (`waitForResponse`, `:231-238`) before `heldDocument.release()` (`:240`) lets the `/login` document replace the old one. The collector's own contract (`e2e/support/expected-responses.ts:66-68`) says to await the request's response **and** Chromium's resource-error console event before asserting `noise()`. When the document is replaced first, the console event is lost and `:248` fails with `outstanding expected response: 401 /api/maps (missing console event)` (CI run 50732713157). Two candidate mechanisms are named in the issue: StrictMode's second queued `GET /api/maps` (responses=2, consoles=1), or a single response whose console message had not yet been emitted. Deadline 2027-01-04 (14-day flaky rule).

## What Changes

`e2e/account-auth.spec.ts` only. The work is diagnosis first, because the mechanism is not established and a guessed guard would not go red (a request still in flight when the document is replaced is cancelled and yields neither a response nor a console event, so a plain delay makes the test greener, not redder).

1. **Diagnose (tasks 1.1).** Instrument the test temporarily with an event-order log registered before `returnLink.click()`: per `/api/maps` and `/api/auth/session` request, `request`, `response` (status), `requestfailed`, the resource-error console event, and `heldDocument.release()`, each with a monotonic timestamp. Run it under `--repeat-each` and full-suite load, and one gate experiment (hold the second queued `GET /api/maps` on a gate; queueing per `http-map-repository.ts:28-30,82-91`). Name the mechanism from that evidence: StrictMode's second queued request (responses 2, consoles 1), a single response whose console event follows the release, or another.
2. **Guard (task 1.2).** A deterministic red that does not depend on the race's luck. A `page.route` holds the second queued `GET /api/maps` on a gate that the test itself releases after a fixed constant (with a comment naming the race it forces), independent of `heldDocument`. Just before `heldDocument.release()` the test records, per path, issued / responded / console-logged, and asserts after the release that each equals the derived expected count of item 3 (`/api/maps` 2, `/api/auth/session` 1), not the count issued at that moment. On the unchanged wait the document is released while the second list request is still held, so it is never paired (cancelled, or answered without its console event): the assertion fails on every run. After the fix the wait outlasts the gate, so the run pairs everything and cannot deadlock. This red is not the literal `:248` `missing console event` of #870's first acceptance criterion; it is a recorded deviation in the PR's 偏离记录 (same class: a document release before every expected 401 is paired). If the diagnosis of item 1 shows a different mechanism, the guard follows it and the PR says so.
3. **Fix (task 1.3).** The request, response and console listeners are registered before `returnLink.click()`. Before `heldDocument.release()` the test waits until each path's issued requests are all paired and no further request of that path is still to come. The "no more requests" condition is derived from the code, not from a snapshot of the issued count: under `next dev` (`scripts/e2e-server.mjs:22`) with `reactStrictMode` (`next.config.ts:6`) the library's load effect (`MapLibrary.tsx:283-305`) runs twice and the second `list()` is queued behind the first. The wait carries its own explicit timeout with a readable error (for example the counts seen), well under the 30 s test timeout, so a single-request run fails readably instead of hanging.
4. **Siblings (task 1.4).** `Sign out wins over a delayed library 401` (`:97`) and the `Genuine … expiry opens a fresh login document` loop (`:257`) are assessed by event-order analysis. The `:257` loop's document is replaced by the product itself (`window.location.assign`, `MapLibrary.tsx:296`), so applying the wait there first needs the `/login` document navigation held by a route, as `:170` does. Each is fixed the same way, or the PR states from the event order why it is not exposed; a `--repeat-each` pass is a regression check only, not that proof.
5. **Exit.** If the diagnosis does not establish a mechanism within its run budget, the work stops: the PR (if any) says `Refs #870` with the run evidence, a follow-up is filed, and the owner is told. The deadline stays 2027-01-04.

## Must preserve

- `:248` `expect(await observed.noise()).toEqual([])`, unchanged; both 401 declarations (`/api/maps`, `/api/auth/session`) unchanged.
- `RECONCILIATION_TIMEOUT_MS` (`expected-responses.ts:22`), `playwright.config.ts` timeout and `retries`, `reactStrictMode`, unchanged.
- The product contract: final URL exactly `/login`, `login-ready` visible, `expiryNavigations` empty, the old session's requests still 401.
- `e2e/support/expected-responses.ts` and its contract test unchanged (the helper-side `settled()` alternative is not taken).

## Impact

Tests only. No product code, decision record or changeset.
