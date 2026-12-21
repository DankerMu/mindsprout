# Proposal

## Why

`e2e/chat-panel.spec.ts` "chat-panel stop mid-turn shows the turn as stopped after reload" is the only e2e evidence that the server stores a chat turn as `stopped` when it sees the client disconnect (`ai-chat-api` "A chat turn is stored when its stream ends", #584). It plays `mock:edit-all` and clicks 停止 after the first op is rendered. The mock sends the three remaining ops 150 ms apart, so the abort must reach the server within about 450 ms. When a CI runner is slow, the server finishes the turn first and stores `completed` (main run 49046026575, PR #802 run 49057980091). Issue #803.

## What Changes

- **Modified `ai-provider`.** A new reserved Chat subject, `mock:wait-after-1`, replies with fixed text, adds one child under the primary root's first first-level node, then waits until the request's signal aborts. It reuses the mock's existing `wait` step, which until now was reachable only through the `script` test seam.
- The stop-mid-turn e2e test sends `mock:wait-after-1` instead of `mock:edit-all`. Its assertions do not change. The server cannot end the turn before the client aborts, so the test has no timing window.
- The test is fixed directly, so it is not quarantined first.

## Impact

- Code: `src/contexts/ai/infrastructure/providers/mock.ts` (Critical Path: providers), `mock-chat.test.ts`, `e2e/chat-panel.spec.ts`.
- Not changed: `statusOf` in `src/app/server/chat-turn.ts`, `MOCK_DELAY_MS`, Playwright retries and timeouts, the behaviour of every existing reserved subject.

## Triage

```text
Issue type: test
Fixture level: compact
Upstream suggested level: absent
Level reason: compact although Concurrency and Legacy packs are selected: the change adds one new mock subject branch and changes no existing subject, no route and no shared concurrency code (the race it removes lives in the test's input, not in production paths), and `src/shared/env.ts` refuses the mock provider in production. The providers directory is a Critical Path, so review is full cross-review anyway.
Blast radius: the mock provider used by every e2e run and local dev; a wrong script could change an existing subject or leave a request hanging.
Selected risk packs: Concurrency / shared state / ordering; Legacy compatibility / examples; Error handling / rollback / partial outputs
Evidence floor: red run of the e2e test with a >450 ms pause before 停止 on today's code, green with the same pause after the fix (pause not committed); mock-chat.test.ts and src/app/api/ai/chat/route.test.ts green; `pnpm verify-ui "chat-panel stop mid-turn"` and full `pnpm e2e` green with zero skips.
```

`design.md` is omitted (compact level).
