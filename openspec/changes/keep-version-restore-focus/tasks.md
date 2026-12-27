## 1. Reproduce and preserve behavior

- [x] 1.1 Reproduce MV16 in a real browser with a held restore. Confirm the pre-fix assertion fails on focus outside the dialog and identify why.
- [x] 1.2 Keep keyboard focus inside version history while pending, including the save phase. Preserve the modal lock, single request, disabled controls and status.
- [x] 1.3 Verify cancellation, retry and close after ordinary failure, and close after success or session expiry. Assert focus returns to 版本 on desktop or 更多 in the narrow header on success and 401. Verify that the 重新登录 link is reachable on 401. Preserve the existing map, version and session contracts.

## 2. Verification

- [x] 2.1 Concurrency / ordering is selected for the handoff from the confirmation to the pending dialog. Run `pnpm verify-ui "restore a version during editing"` or a broader version-history selection. Verify held focus after each interaction, a single restore, no background actions, both themes and wide and narrow entry points. Save screenshots and check console errors.
- [x] 2.2 Error handling is selected for pending and settled focus. Run the version dialog component tests with per-file coverage of each changed production file (at least 90% lines, branches and functions). Cover the outcomes of 1.3.
- [x] 2.3 Documentation is selected for the visible fix. Add a patch changeset, validate this delta strictly and run the docs gate.

No change to shared dialog semantics, API, permissions, storage, dependencies or deployment. The existing 401 response closes the dialog without changing authentication. No new auth, schema, public entry, file handling, resource or compatibility surface.
