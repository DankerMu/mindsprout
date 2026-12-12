## Why

PRD §8 names M6 "导出与打磨". The owner's Stage 1 grill (2026-12-11) split it into three changes run in order: `m6-ui-foundation` (the visual layer and polish), this change, and `m6-intranet-release`. This change adds what M6 promises to users and closes the launch debts earlier decisions deferred to "before the first deployment":

- A map cannot leave the product. PRD §5 promises PNG, SVG, Markdown and OPML export; `src/contexts/export/` holds only placeholders.
- A bad edit or a bad AI turn that was saved cannot be taken back after the page is closed: the undo history is not persisted and no version is kept (TECH §3 names `map_versions` for M6).
- The chat history route returns every turn of a map in one answer (decision 0055 deferred pagination to the first deployment).
- A user cannot change their own password, and the first account to register becomes the admin, whoever it is (decision 0023 deferred both to the first deployment).
- AI output that a cap cut short ends silently, and the editor learns that no AI is configured only after a request fails.
- Three everyday actions have no shortcut, and the three empty screens say nothing about how to start.

## What Changes

- **Export.** An 导出 menu in the editor header with PNG, SVG, Markdown and OPML. Everything runs in the browser from the editor's in-memory map; no API route. Text formats carry every node, notes and floating roots. Images draw the whole map with every node expanded, in a fixed light palette on white; the SVG is hand-written and holds no HTML; the PNG is rasterised from it at 2× and scales down to stay inside the canvas limits of desktop and phone browsers.
- **Version history.** Saving a map stores the content being overwritten as a version, at most one per 10 minutes and 20 per map. A 版本 control lists them by time and node count; 恢复 restores one in place after a confirmation, storing the current content as a version first.
- **Chat history pagination.** The panel loads the newest 50 turns; 加载更早 loads 50 more.
- **Account.** A 修改密码 section on the settings page that ends the account's other sessions. Registration and password change require at least 6 characters, and registration asks for the password twice; sign-in is unchanged. `ADMIN_USERNAME` names the account that becomes admin on registration. **BREAKING** for a fresh database: the first registrant is no longer admin unless it uses that name.
- **AI signals.** A Generate, Grow or Import stream says when a cap dropped nodes, and the editor shows a notice. The editor asks whether AI is configured when it opens a map and shows `AI 未配置` before any request.
- **Shortcuts.** Ctrl/Cmd+/ toggles the chat panel, Ctrl/Cmd+. toggles collapse, Shift+Enter edits the note.
- **Empty states.** Static guidance on the empty library, the empty canvas and the empty chat panel.
- **Decisions without code.** OAuth and email login are not in v1; registration stays open; concurrent-edit protection is not built. Each closes an item decision 0023 or 0055 left pending.

## Capabilities

### New Capabilities

- `map-export`: the 导出 menu, the four formats, their content rules, file names and failure handling.
- `map-versions`: version storage, the snapshot rule, retention, the list and restore routes, and the 版本历史 dialog.
- `editor-shortcuts`: the three new shortcuts, where each is inert, and their menu hints.
- `empty-states`: the guidance on the empty library, the empty canvas and the empty chat panel.
- `account-password`: changing one's own password, the route and the settings section.
- `ai-availability`: the AI status route and the editor's up-front `AI 未配置` state.

### Modified Capabilities

- `account-auth`: registration requires 6 characters and a matching confirmation; the admin is the account named by `ADMIN_USERNAME`, not the first registrant. The requirement "First account becomes the single admin" is removed and a requirement named for the new rule takes its place.
- `chat-history`: the read route and the panel's view are paged; the clear route's scenario follows the new read answer.
- `chat-panel`: the panel loads the newest page and offers 加载更早; its session lock covers tree-editing shortcuts.
- `ai-provider`: an attempt reports whether a cap dropped nodes; the mock gains a script that exceeds a cap.
- `ai-generate-api`, `ai-grow-api`, `ai-import-api`: the terminal `done` event carries `truncated`.
- `notices`: the truncation notice (added to the capability `m6-ui-foundation` creates).
- `map-library`: the README limitations no longer include export and password change, and describe AI as optional instead of absent.
- `map-persistence`: a version restore stamps `updatedAt` on the server.
- `topic-generation`, `node-grow`, `text-import`: the session lock covers tree-editing shortcuts, not the chat panel shortcut.

## Impact

- **Code:** `src/contexts/export/` (first real code, with its `acl/`), `src/contexts/account/` and `db/migrations/` (versions, paged chat read, password change, admin rule — Critical Paths), `src/app/api/` (five new or changed routes — Critical Path, with `schemas/openapi.yaml`, its snapshot and `smoke/api.hurl`), `src/contexts/ai/` (truncation flag, mock script — the providers directory is a Critical Path), `src/contexts/map/` (editor store, menu registry, ports), `src/components/`, `src/shared/env.ts`, `src/app/globals.css`.
- **Database:** one migration, `map_versions`, under row-level security.
- **Environment:** one new optional key, `ADMIN_USERNAME`.
- **Dependencies:** none added. `html-to-image`, named in TECH §2, is not installed.
- **Order:** every task that touches a surface `m6-ui-foundation` rebuilds depends on that change's issue (Epic #659). This change archives after `m6-ui-foundation` archives, because it adds requirements to capabilities that change creates.
- **Docs:** PRD §5, §8 and §9, TECH §2, §3, §8 and §9, README, `CONTEXT.md`, `AGENTS.md` (the account row of Module Boundaries), `openspec/glossary.md`, `docs/engineering/database.md`, `.env.example`; four decision records. Each statement is edited by the task that makes it false (`tasks.md`).
