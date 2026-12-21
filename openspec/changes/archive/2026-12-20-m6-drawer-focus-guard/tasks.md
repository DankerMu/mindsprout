# Tasks

## 1. Spec

- [x] 1.1 Amend the Focus clause and the scenario "Focus moves into the drawer and stays off the canvas" of `responsive-viewing` "Chat and note are modal full-width drawers, one at a time" to allow at most one stop on the invisible focus guard per pass (issue #861). Verify: `openspec validate m6-drawer-focus-guard --strict`; the wording matches `e2e/support/tab-walk.ts` `expectContainedTab`.
- [x] 1.2 Archive the change. Verify: `openspec validate --specs --strict`.
