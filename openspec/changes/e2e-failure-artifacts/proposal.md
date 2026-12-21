# Proposal

## Why

`e2e/canvas-editing.spec.ts` "opens a new root and a measured forest inside the canvas without manual fit" failed once on CI (run 49049736476, PR #796): after 新建导图 the URL stayed `/` for 5 s. Issue #800 names three causes the log cannot tell apart:

1. a slow `PUT /api/maps/<id>`;
2. a slow `/maps/[id]` compile or RSC response;
3. `navigate` never called.

The trace, the failure screenshot and `error-context.md` were written to `test-results/`, but `.github/workflows/ci.yml` uploads only `.run/ui-evidence/`, so nothing survived.

Since then, `e2e-route-warmup` (c7cf971, owner decision of 2026-12-20) requests every route once before any test. That removes the cold compiles behind causes 1 and 2, which #800 had listed as out of scope. No failure of this test has been seen since: the failed CI runs from 2026-12-20 on are the m2-acceptance timeout fixed by #868, and one unrelated account-auth noise failure.

## What Changes

- **Modified `ci-e2e-results`.** When the E2E job fails, CI uploads `test-results/` (trace, screenshot, `error-context.md` per failed test) as the artifact `e2e-failure-artifacts`. The existing `ui-evidence` upload is unchanged.
- The cause of the single 2026-12-13 failure is not classified: one sample with no trace cannot be. The PR records what was observed and what is inferred. A recurrence now leaves a trace that tells the three causes apart, through its network panel and its step timing.
- Evidence: `pnpm verify-ui "opens a new root and a measured forest" --repeat-each=30` on a freshly started e2e server.

## Impact

- Code: `.github/workflows/ci.yml` (Critical Path: gate integrity). No test or product code.
- Not changed: Playwright config (`trace: 'retain-on-failure'` and `screenshot: 'only-on-failure'` already write the files), timeouts, retries, the `ui-evidence` step.

## Triage

```text
Issue type: test
Fixture level: expanded
Upstream suggested level: absent (issue readiness: needs-triage)
Blast radius: the required E2E job; a broken step could fail every run or upload secrets.
Selected risk packs: Config / project setup; Auth / permissions / secrets; Error handling / rollback / partial outputs; Legacy compatibility / examples
Evidence floor: `pnpm test:guardrails` green; the workflow diff keeps every clause of "E2E result checking preserves failure and artifact contracts"; a deliberate red CI run on a throwaway draft PR shows the artifact with trace.zip, a screenshot and error-context.md beside `ui-evidence` in the same run, and is closed unmerged; repeat-each=30 green on a cold server; full `pnpm e2e` green.
```
