---
id: 0065
title: Warm the native harness's setup routes before its first page
kind: testing
status: implemented
date: 2026-12-21
---

# Warm the native harness's setup routes before its first page

## Problem

`Installed native HMR (linux-x64-gnu)` fails intermittently with `locator.waitFor: Timeout ~4960ms exceeded … map-editor-ready` ([#849](https://github.com/DankerMu/mindsprout/issues/849)). It feeds `All checks passed`, so each failure blocks merges. The artifact of failed restored-lifecycle run 50225481767 places the timeout in phase `public-map-setup`, the browser's first editor visit, not in a measured restart or source-change navigation. There, the first compile of `/maps/[id]` (server `GET /maps/… 200 in 3.2s`, client `[Fast Refresh] rebuilding … 2409ms`) fills most of the five-second readiness budget. That compile takes 2.1–3.2 s across runs; it follows runner speed and does not regress across merges.

## Decision

The owner chose warm-up on 2026-12-20 and re-confirmed it on 2026-12-21, knowing that decisions 0027, 0030 and 0038 reject it.

- In its first server lifecycle only, after `registerNativeProbeUser` and before the first page, the harness GETs `/` and then `/maps/warmup` once each through the browser context's request client, so they carry the probe user's session. `warmup` matches no stored map, because map ids are 21-character nanoids.
- Each request follows no redirect, has an explicit 30000 ms timeout and must answer 200. Any other answer, a timeout or a transport failure fails the run before a page exists, with fixed text naming the path and, when there is one, the status.
- Each request's path, status and rounded elapsed milliseconds go to `result.json` only, not to `public-create-evidence` or `safe/summary.json`.
- Restarted lifecycles are not warmed: the health route stays the first request a restarted server serves. The five-second budget, readiness assertions, measured navigations and browser-noise rules are unchanged.

This partially supersedes only "warmup requests" in [decision 0027](0027-signed-in-native-hmr-database.md)'s "Do not add retries, warmup requests, extra page navigation, database resets or reporter rewriting". It adopts, for the setup routes only, the warm-up alternative that [decision 0038](0038-delete-darwin-native-ci-leg.md) and [decision 0030](0030-native-navigation-diagnostic-profiling.md) rejected:

- 0038: "Warm-up would hide real first-visit latency regressions." It does, for setup's first visit to `/` and `/maps/[id]`; that visit is preparation, not a measured navigation, and the measured navigations are unchanged (see Consequences).
- 0030: warm-up "would alter the qualification contract rather than explain it." It alters the contract openly here, through this record, rather than as a silent repair of a failed attempt. The cause is explained: the route's first compile.

## Alternatives considered

- **Raise the five-second budget.** [Decision 0031](0031-public-create-readiness-evidence.md) rejects deadline extension: it changes what every navigation measures, including the restored-lifecycle and source-change navigations the probe exists for, to absorb one setup compile.
- **Keep rerunning failed jobs.** Each failure still blocks a merge until someone reruns it, and a rerun is an undeclared retry that qualifies nothing.
- **Persist the development cache in CI.** The installed-native action caches only the pnpm store, so each job starts with no `.next/dev`. A persisted `.next/dev` makes qualification depend on cache identity and still pays the compile whenever the cache key changes.
- **Find what lengthens editor hydration.** Server logs from passing and failing runs show the same first compile, scaled by runner speed; there is no regression to find.
- **Measure only client readiness.** Decision 0038 rejects this: it rewrites the measured qualification that decision 0031 fixes, and it would change every navigation's measurement, not just setup's.

## Consequences

- No job gates the cold first compile of `/` and `/maps/[id]`: the Playwright e2e also warms every route before its first test ([#863](https://github.com/DankerMu/mindsprout/pull/863)). A regression in that compile shows only in the recorded `setupWarmup` elapsed milliseconds and in the 30000 ms limit.
- Restarted lifecycles and the first editor navigation after a source change are measured as before. The retained editor compiles `/maps/[id]` before the source change with or without the warm-up.
- Decision 0031's deadline and late-evidence rules, and decision 0035's default public-create evidence, are unchanged; the warm-up runs before the public-create attempt and adds no observer channel or request inside it.
- The warm-up runs in every invocation (installed or candidate, with or without `--profile`); a profiled invocation adds none beyond it.
- Rollback removes the helper, its call and this record together. That reopens #849 and restores the cold compile inside setup's readiness budget.
