# Tasks

## Risk packs

- Selected: Concurrency / shared state / ordering. The fix exists to remove a race between the client's abort and the server's terminal event. Covered by 1.1 (the subject ends only after abort) and 2.1 (red with a pause on today's code, green after).
- Selected: Legacy compatibility / examples. Every existing reserved subject keeps its script. Covered by 1.2.
- Selected: Error handling / rollback / partial outputs. The aborted turn is stored as `stopped` with the op it sent. Covered by 2.1's unchanged assertions (`stopped`, `added` 1, saved children).
- Not selected: Public API / CLI (no route or schema changes); Config (`MOCK_DELAY_MS` unchanged); File IO; Schema; Auth / secrets (mock only, no key); Resource limits (a hung request is ended by the client's abort, or by the route's existing 120 s idle timeout); Release; Documentation (the reserved subjects are documented only in the `ai-provider` spec, updated by this change).

## 1. Mock subject

- [x] 1.1 Add `mock:wait-after-1` to the Chat script in `src/contexts/ai/infrastructure/providers/mock.ts`: `[CHAT_REPLY, add(first ?? 'n1'), { type: 'wait', … }]`, where `first` is the primary root's first first-level node and `n1` the primary root. Tests first in `mock-chat.test.ts`, driving `provider.streamEvents(task, signal)` directly (not `scriptedChat`/`generate()`, which return normally on a client abort, `generate.ts:167-168`), with `delayMs: 0`:
  - Input: `mock:wait-after-1` on an outline whose primary root has first-level nodes, nothing selected. Output: the reply text, then exactly one `add_children` of one child under the first first-level node; a further `next()` is still unsettled after microtasks and timers are flushed.
  - Input: `controller.abort(reason)` while that `next()` is pending. Output: it rejects with the same `reason` object, and no further event is produced.
  - Input: `mock:wait-after-1` on an outline whose primary root has no first-level node, with a floating node selected. Output: the one `add_children` is under the primary root (`n1`), not under the selected node.
    Verify: `pnpm test:unit src/contexts/ai/infrastructure/providers/mock-chat.test.ts` (red before, green after; the file keeps 90% per-file branch coverage).
- [x] 1.2 Add `mock:wait-after-1` to the subject walk "every Chat script names only Chat tools" (`mock-chat.test.ts`). Verify: existing `mock-chat.test.ts` cases and `src/app/api/ai/chat/route.test.ts` pass unchanged.

## 2. E2E

- [x] 2.1 In `e2e/chat-panel.spec.ts` "chat-panel stop mid-turn shows the turn as stopped after reload", send `mock:wait-after-1` instead of `mock:edit-all`; keep every assertion. Red first: on today's code, with a temporary 1000 ms wait between `await applied;` and the 停止 click, the test fails; after the fix, with the same wait, it passes. The wait is not committed. Verify: `pnpm verify-ui "chat-panel stop mid-turn"`, then full `pnpm e2e` with zero skips.

## 3. Close

- [x] 3.1 Archive the change after merge. Verify: `openspec validate --specs --strict`.
