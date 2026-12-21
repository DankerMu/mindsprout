# Tasks

## Risk packs

- Selected: Concurrency / shared state / ordering. The defect is an ordering race between the editor's passive effects and the test's click. Covered by 1.1, red then green under the stall patch, and 1.2, repeated runs.
- Not selected: all other packs. The change is one test's waits; no product code, config, IO, schema, auth, limits, error paths, release or docs are involved.

## 1. Test

- [x] 1.1 In `src/app/maps/[id]/MapEditor.test.tsx`, test "hands the session generate source to the editor, so 生成 posts with the session binding":
  - After `fireEvent.change`, `await waitFor(() => expect(screen.getByRole('button', { name: '生成' })).toBeEnabled())`, or an equivalent `disabled === false` check.
  - Then click, then `await waitFor(() => expect(generate).toHaveLength(1))`, then wait for `停止生成` to be absent.
  - Keep the `toStrictEqual` assertion unchanged.
  - Red first with `.workplans/851/851-red-harness.patch` (local, not committed). On the old test, `git apply` the patch and run `DIAG_STALL=3 pnpm vitest run 'src/app/maps/[id]/MapEditor.test.tsx'`. Expected: the run fails with `expected [] to strictly equal`, and the patch's stderr prints `DIAG before click: disabled=true`, which shows the disabled-button cause rather than only a failure text both causes share. With the patch applied to the new test, the same command passes, and the patch's diagnostic printed after the wait for 生成 reads `disabled=false`. Record both diagnostic lines in the PR. `DIAG_STALL=0` passes on both. Then `git apply -R` the patch. The patch may need its hunk offsets adjusted for the new test; record any adjustment.
- [x] 1.2 Repeat: run `pnpm vitest run 'src/app/maps/[id]/MapEditor.test.tsx'` 80 times, each as a separate process, because the session cache is per worker. Expected: 80/80 green. Also run `pnpm test:unit 'src/app/maps/[id]/MapEditor.test.tsx'`; its tests pass. Coverage is unaffected, because only a test file changes.

## 2. Close

- [x] 2.1 Archive the change after merge. Verify: `openspec validate --specs --strict`.
