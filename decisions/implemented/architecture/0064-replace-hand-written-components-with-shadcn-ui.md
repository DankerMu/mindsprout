---
id: 0064
title: Replace the hand-written editor components with shadcn/ui
kind: architecture
status: implemented
date: 2026-12-12
---

# Replace the hand-written editor components with shadcn/ui

## Problem

The node context menu (`ContextMenu.tsx`), the note panel, the chat panel, the import dialog and the inline title editor are hand-written over native controls and CSS Modules. In the Stage 1 grill (2026-12-11) the owner decided to replace them with shadcn/ui components ([decision 0062](0062-adopt-tailwind-css-and-shadcn-ui.md)) and to revise their specs and e2e to the new components' behaviour (`openspec/changes/archive/2026-12-18-m6-ui-foundation`, design D6 and D7). This record states what the replacement changes for the user and what it keeps.

## Decision

### Context menu

- **Kept.** The registry in `src/contexts/map/application/menu/` stays the single source of items, labels, enablement and actions. The ten items and their order, which items are disabled where, item scope and the action each item runs do not change, nor the labels of [decision 0050](../../implemented/feature/0050-collapse-controls-use-child-specific-labels.md). A press on a disabled item or on padding changes nothing. A right-click on a focused inline title input opens the browser's own menu. The menu does not open while an AI session runs.
- **Rebuilt.** The view is the shadcn menu component of the recorded flavour. It opens at the pointer for the node React Flow reports, with items computed for that node. If the flavour's context-menu component cannot take its target that way, the same flavour's menu component is anchored at the pointer.
- **Changed for the user.**
  - A submenu opens as its own popup and is marked with an arrow. In a viewport of at least 640 × 480 px it opens beside its parent item and the menu and its submenus lie fully inside the viewport. In a smaller viewport the menu and an open submenu each stay inside the viewport and scroll within themselves.
  - A disabled item shows why, as visible secondary text and as its accessible description, not as part of its name. The registry gains this one optional field, the disabled reason. An item disabled only because an AI session runs has none, since the menu does not open then.
- **Pinned keyboard and focus behaviour.** Focus enters the menu when it opens. Arrow keys move; Enter and Space activate an item or open a submenu; ArrowRight opens and ArrowLeft closes a submenu; Escape closes an open submenu with focus back on its parent item, and otherwise closes the menu with focus on the canvas. A press outside closes the menu and runs no item. After an item with no focus target of its own runs, focus is on the canvas. Canvas shortcuts do nothing while the menu is open.
- **Left to the component.** Tab, Home and End, wrap-around, typeahead, keys with modifiers or an IME composition, hover-open timing, which item is focused first, whether a disabled item can take focus, and whether an outside press also reaches what is under it. The tests that pin these today are rewritten to what the component does.

### Note panel, chat panel, import dialog, inline title editor

- **Note panel.** At 640 px and wider it stays a docked, non-modal side panel, rebuilt from the shared label and text area. Commit-on-blur and the note indicator do not change. Below 640 px it is a full-width drawer (`responsive-viewing`).
- **Chat panel.** At 640 px and wider it stays docked beside the canvas; below 640 px it is a full-width drawer (`responsive-viewing`).
  - It gains a header with the title 对话 and a close button named 关闭对话, which closes the panel as the 对话 toggle does and moves focus to the canvas.
  - 清空对话 confirms through the shared confirmation dialog with its existing sentence and the buttons 清空 and 取消; 取消 and Escape send nothing and return focus to 清空对话. The inline confirmation region is removed.
  - A chat failure shows inside the panel above the input if the panel is open when it happens, and as an editor notice if the panel is closed. The texts do not change. The in-panel failure has its own 关闭提示 control and stays until dismissed, replaced by a newer chat failure, or cleared by the next sent message; closing and reopening the panel keeps it. Session expiry is always an editor notice, and `ai-unavailable` with the panel open shows only the panel's existing unavailable state.
- **Import dialog.** A shared modal dialog titled `导入到「<target title>」`, `导入到「未命名节点」` for an empty title; a long title is truncated in the visible title and whole in the accessible name. Escape and 取消 close it and it has no other close control. A press outside does not close it, so pasted text is not lost by a stray click. Focus returns to the canvas on every close.
- **Inline title editor.** It takes the shared input's styling. Its behaviour, including the long-title and empty-title rules, does not change.

### What stays with earlier decisions

- [Decision 0003](../../implemented/architecture/0003-treeop-single-mutation-protocol.md): every change still dispatches a `TreeOp` through the reducer; menu entries stay registrations without operation-specific rendering branches; menu activation still rechecks live ownership; submenu Escape and ArrowLeft still return focus to the parent item; note drafts and their single blur commit, and the menu's focus request for 编辑备注 without autofocus on ordinary selection, do not change.
- [Decision 0011](../../implemented/architecture/0011-session-storage-failure-boundaries.md): the editor keeps one notice slot, and every notice is dismissed explicitly, never by a timer. The in-panel chat failure is panel state outside that slot; it has no timer either.
- [Decision 0054](../../implemented/architecture/0054-text-import-ai-mode.md): 导入文本… in the node menu still opens the import, and the import mode is unchanged.
- [Decision 0055](../../implemented/architecture/0055-chat-mode-and-ai-event-port.md): closing the chat panel, now also by 关闭对话, still does not stop a running chat.

## Alternatives considered

- **Restyle the hand-written components with Tailwind and keep their behaviour and specs:** rejected; the owner chose replacement with shadcn components and revised specs (2026-12-11).
- **Pin every keyboard detail of the old menu on the new one:** rejected; the specs pin only the list above, and what they leave to the component is tested as the component does it.
- **Close the import dialog on a press outside, the dialog's default:** rejected; a stray click would lose pasted text.

## Consequences

- `e2e/context-menu.spec.ts` and `e2e/context-menu-focus.spec.ts` are rewritten before the menu view is replaced and fail against the old view where the behaviour changes. Every other e2e spec changes only where a delta of `m6-ui-foundation` revises its scenario, such as the import dialog locator and the 清空对话 confirmation step, or where the new menu changes how it is opened; a control keeps its role and accessible name wherever its behaviour does not change.
- The `canvas-editing` requirement "Context menu pointer focus" (archived change `menu-pointer-focus`) stays binding; the rewritten specs prove it on the new view.
- `ContextMenu.tsx` and its tests are deleted in the pull request that adds the new view (task 7.8), with no period in which both menus exist.
- The specs `canvas-editing`, `chat-panel` and `text-import` carry the changed behaviour as deltas of `m6-ui-foundation`.
- No active decision record is superseded: decisions 0003, 0011, 0050, 0054 and 0055 keep every statement of their Decision sections, and none of them is edited.
- Every replaced surface has a dark appearance under [decision 0063](../feature/0063-full-site-dark-mode-with-three-state-switch.md).
- Implemented in [M6 UI Epic #659](https://github.com/DankerMu/mindsprout/issues/659): the disabled reason in [#835](https://github.com/DankerMu/mindsprout/pull/835), the menu view in [#836](https://github.com/DankerMu/mindsprout/pull/836) and its visible reason in [#837](https://github.com/DankerMu/mindsprout/pull/837); the note panel in [#838](https://github.com/DankerMu/mindsprout/pull/838); the import dialog in [#839](https://github.com/DankerMu/mindsprout/pull/839); the chat panel header and confirmation in [#819](https://github.com/DankerMu/mindsprout/pull/819) and its in-panel failure in [#844](https://github.com/DankerMu/mindsprout/pull/844); the inline title editor in [#834](https://github.com/DankerMu/mindsprout/pull/834); the drawers below 640 px in [#842](https://github.com/DankerMu/mindsprout/pull/842) and [#843](https://github.com/DankerMu/mindsprout/pull/843). The menu view replaced `ContextMenu.tsx` and its tests in place in [#836](https://github.com/DankerMu/mindsprout/pull/836), so no two menus existed at once; it handles Tab itself, closing the menu, because Base UI's Tab would move focus to its focus guard while the menu stays open. The drawers' Base UI focus guard adds one invisible Tab stop; owner acceptance of that was requested in [#842](https://github.com/DankerMu/mindsprout/pull/842).
