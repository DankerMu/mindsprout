# Proposal

## Why

`e2e/m2-acceptance.spec.ts` "M2 acceptance — two devices, pending-edit recovery and owner-only maps" runs three scenarios inside one `test()`, which therefore has one 30 s budget for all three:

- two devices plus recovery of a pending edit after the session expires;
- Bob sees only his own maps and gets 404 on Alice's;
- the admin gets 404 on Alice's map.

On the 2-worker CI it takes 16–28.5 s (the 12 passing runs tabled in #804, from 16.4 s on 49052218681 to 28.5 s on main run 49046026575) and grows as the whole suite slows. It timed out at 30.4 s on PR #802 (run 49057980091) and at 30.2 s on main (run 50740602811, `1d3f8e0`), and the error names no scenario. Issue #804.

## What Changes

- **New `acceptance-walks`.** The M2 acceptance walk is three independent tests in one `test.describe`. Each sets up the state it needs, keeps every assertion it had in the single test, and checks its own pages for zero noise. The Bob and admin tests register Alice and seed her map through the API (`seedRecords`) instead of building it through the UI, and each uses fresh browser contexts, so neither depends on the first test.
- Shared setup moves into helpers inside the spec file instead of being copied per test.
- No retry, skip, `test.slow`, `test.setTimeout`, and no change to the global timeout.

## Impact

- Code: `e2e/m2-acceptance.spec.ts` only, plus `e2e/support/` if a helper is shared with another spec.
- Not affected: product code, the other test of the same file ("M2 authentication waits for hydration after load"), Playwright config.

## Triage

```text
Issue type: test
Fixture level: compact
Upstream suggested level: absent
Blast radius: one required e2e test; a wrong split could silently drop an assertion of the M2 acceptance walk.
Selected risk packs: Concurrency / shared state / ordering; Legacy compatibility / examples; Resource limits
Evidence floor: an assertion-by-assertion map from the old test (:260-373) to the three new tests in the PR; each new test passes alone via `pnpm verify-ui "<title>"` with exactly `1 passed`; full `pnpm e2e` green with zero skips; the CI E2E job's per-test durations recorded in the PR (scenario 1 ≤ 20 s, scenarios 2 and 3 ≤ 10 s each); `pnpm duplicate-code` green (`jscpd` scans `src/` only; e2e duplication is checked in review).
```

`design.md` is omitted (compact level).
