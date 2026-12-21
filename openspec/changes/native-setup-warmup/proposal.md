# Proposal

## Why

The CI job "Installed native HMR (linux-x64-gnu)" fails intermittently with `locator.waitFor: Timeout ~4960ms exceeded … map-editor-ready` (#849). Because it feeds "All checks passed", each failure blocks merges; it failed on main for #701 and #702 and on PR #863 (passed on rerun).

The native artifact of failed run 50225481767 places the timeout in the `public-map-setup` phase, the browser's first visit to the editor, not in the restored-lifecycle measurement. Timeline from the 新建导图 click:

- +1.0 s: RSC request for `/maps/<id>`;
- +1.2 s to +3.5 s: `[Fast Refresh] rebuilding … done in 2409ms`, the first compile of `/maps/[id]` (server log: `GET /maps/… 200 in 3.2s (next.js: 3.2s)`);
- +4.8 s: the editor's `GET /api/maps/<id>`;
- +5.3 s: the readiness wait times out.

The first compile of the route, which depends on runner speed (2.1–3.2 s across runs), fills most of the five-second budget. On 2026-12-20 the owner chose to warm the setup routes before the first browser navigation and record the decision (decision 0065), instead of raising the budget.

## What Changes

- **Added to `development-navigation`.** In its first server lifecycle only, after registering the probe user and before the first page is created, the native harness requests `/` and `/maps/warmup` once each with the probe user's session; each must answer 200 unredirected, or the run fails. Restarted lifecycles stay unwarmed (`scripts/native-hmr.mjs:176`, "No page warmup"), and the first navigation after a source change is measured unchanged, because the retained editor compiles the route before the source change in any case.
- **Decision 0065** (`decisions/implemented/testing/`). It partially supersedes only "warmup requests" in 0027's "Do not add retries, warmup requests, extra page navigation, database resets or reporter rewriting", and answers the warm-up alternative that 0038 rejected ("Warm-up would hide real first-visit latency regressions") and that 0030 rejected ("would alter the qualification contract rather than explain it"). Consequence owned by 0065: the cold first compile of `/` and `/maps/[id]` is no longer gated by any job (the Playwright e2e also warms, #863). 0031's deadline and late-evidence rules are unchanged. 0027, 0038 and 0030 each get a back-link. `docs/engineering/native-hmr.md:75` is amended to except the decision 0065 setup warm-up; `:71` stays (it describes the observers, which still add no requests); the browser-mode section describes the warm-up (paths, 30000 ms, first lifecycle only).

The owner made this choice on 2026-12-20 knowing that 0027, 0038 and 0030 reject warm-up.

## Impact

- Code: a `warmSetupRoutes(context, origin)` helper in `scripts/native-hmr-support.mjs` with tests in `scripts/native-hmr-setup.test.mjs` (the probe-setup tests move there with it: `native-hmr-support.test.mjs` sits at ESLint's 700-line `max-lines`); one call in `scripts/native-hmr.mjs` `startRuntime`.
- Docs and records: decision 0065; back-links in 0027, 0030, 0038; `docs/engineering/native-hmr.md`.
- Not affected: the Playwright e2e warm-up (#863), the five-second budget, `.github/workflows/`.

## Triage

```text
Issue type: test
Fixture level: compact
Upstream suggested level: absent
Blast radius: the required native HMR job; a wrong warm-up could mask a real first-compile regression in setup or break the restored-lifecycle reconnect contract.
Selected risk packs: Concurrency / shared state / ordering; Error handling / rollback / partial outputs; Legacy compatibility / examples
Evidence floor: `pnpm native:browser:test` green with the new helper tests; local macOS arm64 `pnpm native:browser restored-lifecycle <out>` and `source-change <out>` at the PR head, against the frozen installed tree (head SHA, command, exit code, `result.json` status), as `development-navigation` "Native-surface changes carry local macOS arm64 qualification" requires; the PR's green linux native job; `pnpm decisions:check`; `pnpm docs:check`.
```

`design.md` is omitted (compact level).
