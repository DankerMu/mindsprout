# Proposal

## Why

`src/app/maps/[id]/MapEditor.test.tsx`, test "editor composition > hands the session generate source to the editor, so 生成 posts with the session binding", fails intermittently with `expected [] to strictly equal [ … ]` at :520. It happened on CI for PR #850 (run 50255735455) and naturally once in 80 local runs. Issue #851.

The issue's stated cause does not hold: the click path is synchronous, so a submitted click records the request before `fireEvent.click` returns. A diagnosis run on 2026-12-21 confirmed the actual cause.

1. The editor mounts outside `act`, after the session repository and the map load resolve. React runs that mount's passive effects in a separate Scheduler task, which is `setImmediate` under Node.
2. `findByRole('textbox', { name: '主题' })` can return before that task runs. RTL's `setTimeout(0)` tail fires first when ≥1 ms passes in the same loop turn.
3. `fireEvent.change` then writes the topic draft to the store before the form's store subscription exists, so the form does not re-render. 生成 stays `disabled={!valid}` (`src/components/editor/TopicForm.tsx:96,138`), and the click submits nothing.
4. `停止生成` never appears, so the wait at :517 passes at once, and the record is `[]`.

A test harness patch that stalls 3 ms in the editor's layout effect reproduces this 10/10 (`disabled=true` before the click). Waiting for `generate` to hold one request, as the issue proposed, stays red under the same patch. The product behaves correctly: after the effects run, the field shows 组合.

## What Changes

- **New `test-synchronisation`.** A test that fills a form and then submits it waits until the submit control is enabled before it clicks.
- The test waits for 生成 to be enabled after `fireEvent.change`, clicks, waits until `generate` holds one request and `停止生成` is absent, then asserts the body and binding unchanged.

## Impact

- Code: `src/app/maps/[id]/MapEditor.test.tsx` only.
- Not changed: product code. Siblings checked and not affected: the chat-history test in the same file (its click handler reads the store directly and was green under the stall patch); `src/app/MapLibraryClient.test.tsx:91-93`; `src/app/providers/MapRepositoryProvider.session.test.tsx:292,320-322,413`. They were read only, not run under the stall, and none of them writes to an external store and then relies on a re-render before clicking. No other `src/**/*.test.tsx` runs `fireEvent.change` right after a `findBy`.

## Triage

```text
Issue type: test
Fixture level: none
Upstream suggested level: absent (cause confirmed test-only by diagnosis)
Blast radius: one unit test; a wrong wait could hang until vitest's timeout or assert too early again.
Selected risk packs: Concurrency / shared state / ordering
Evidence floor: red with the stall patch on the old test, green with the same patch on the new test; 80 runs of the file in separate processes, all green; `pnpm test:unit` coverage gate unaffected (test file only).
```

`design.md` is omitted (level none).
