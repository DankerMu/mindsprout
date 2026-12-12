# Proposal

## Why

PRD §8 M6 is "导出与打磨". The owner's Stage 1 grill (2026-12-11) split M6 into three changes that run in order: this one (`m6-ui-foundation`), then `m6-export-and-history`, then `m6-intranet-release`. This change is the "打磨" half and the base the other two build their new screens on.

A browser walk of every screen on 2026-12-11 found that the app has no shared visual layer:

- The sign-in, registration and status pages use browser-default styling; the editor header, toolbar, context menu and notices are native controls; the list pages use a third style. TECH §2 names Tailwind CSS + shadcn/ui, and neither is installed.
- With the system in dark mode only the map nodes turn dark; pages, panels and menus stay white.
- A node title never wraps. One long AI-written title was 949 px wide, widened its whole column and pushed edges through other nodes.
- The editor never shows that a save is running or done, and a failed save has no retry.
- At phone width the editor header folds into vertical text and the note card covers the canvas, although PRD §5 promises "响应式网页可看".
- Unknown routes show the framework's English 404; map status pages are bare text; every browser tab is titled "MindSprout".

The owner decided:

- Adopt Tailwind CSS + shadcn/ui and migrate every screen to it.
- Replace the hand-written context menu, inline title editor, note panel, chat panel and import dialog with shadcn components, and revise their specs and e2e to the new components' behaviour.
- Give the whole site a dark mode that follows the system and has a manual switch.
- Do every polish item listed under What Changes.

## What Changes

- **Visual layer (new `ui-foundation`).**
  - Tailwind CSS and shadcn/ui are installed. Shared controls (button, input, dialog, confirmation dialog, menu, drawer, notice, loading) come from vendored shadcn components.
  - One set of semantic colour tokens, including the six node colour tokens, serves every screen in both themes.
  - Screens migrate one surface per pull request. CSS Modules and Tailwind coexist during the migration under a written cutover exception; the last task deletes the remaining CSS Modules and a repository check keeps them out.
- **Dark mode (new `theme`).** Every page, panel, menu and the canvas has a dark appearance. The theme follows the system by default; a three-state switch (浅色 / 深色 / 跟随系统) overrides it and is remembered in the browser.
- **Hand-written components replaced (modified `canvas-editing`, `chat-panel`, `text-import`).**
  - The node context menu becomes a shadcn menu: submenus open as their own popup with an arrow marker, keyboard and focus follow the menu component, and a disabled item says why it is disabled.
  - The note panel, the import dialog and the chat panel's confirmation use shadcn dialog and drawer components. The import dialog's title names the target node.
  - The chat panel gains a header with its title and a close button, and shows a chat failure inside the panel.
  - The inline title editor uses the shared input; its behaviour does not change.
- **Canvas (modified `canvas-editing`, `canvas-layout`).**
  - A node has a maximum width and wraps its title; the layout uses the wrapped height.
  - Root nodes are visually heavier than other nodes.
  - The collapsed-count badge is a control that expands or collapses the node.
  - Edges are not keyboard focus stops.
- **Editor chrome (new `editor-chrome`).**
  - The header truncates a long map title to one line.
  - A permanent AI status ("AI 正在生成…" with the stop control) has a fixed place and does not shift the header.
  - A failed generation offers 撤销并重试.
- **Save status (modified `map-persistence`).** The header always shows 保存中 / 已保存 / 保存失败. A failed save has a 重试 control. Leaving the page with unsaved changes asks for confirmation.
- **Notices (new `notices`).** Editor notices are an overlay with a level (info, warning, error). They do not push the canvas down and can be dismissed.
- **Page states (new `page-states`).**
  - A localized not-found page and one status-page layout with a way back replace the bare text pages.
  - One loading presentation is used wherever content is pending.
  - Each page sets its browser tab title; the editor's includes the map title.
  - A signed-in visit to `/login` or `/register` still shows the form, with `已登录为 <username>` and a link 进入导图库 above it. A redirect would break account switching and same-account re-login.
- **Narrow screens (new `responsive-viewing`).** At phone width every page is readable without horizontal scrolling; the editor header collapses into a menu, and chat and note open as full-width drawers. Editing at phone width is not guaranteed.
- **Forms and lists (modified `provider-settings`, `account-admin`, `map-library`).**
  - The provider settings form is one field per row with each error beside its field; 清除配置 asks for confirmation; the Ollama hint is rewritten for an intranet deployment.
  - The admin password reset uses the shared confirmation dialog.
  - Library rows label the time as 更新于. 新建导图 opens the newest untouched empty map instead of creating another.
- **Documentation.** Three decision records: Tailwind + shadcn adoption with the cutover exception, full-site dark mode, and replacing the hand-written components. Each statement this change makes false is edited by the task that makes it false:
  - TECH §2 (style row, component flavour) and TECH §7 (`app/globals.css`, `components/ui/`);
  - the `AGENTS.md` Naming rule (vendored file names) and its "Code Canonicality → Enforcement" table (the CSS Module ban);
  - `docs/engineering/typescript-rules.md` ("mixing CSS systems" is suspended during the migration);
  - `constraints.yaml` and the enforcement index (the CSS Module ban);
  - README Known Limitations.

## Capabilities

### New Capabilities

- `ui-foundation`: the shared visual layer: vendored shadcn components, semantic colour tokens, and the rule that no CSS Module remains.
- `theme`: light and dark appearance, the system default, the three-state switch and its persistence.
- `editor-chrome`: the editor header: the order of its controls, title truncation, the fixed AI status and the retry offer after a failed generation.
- `notices`: how editor notices are presented, levelled and dismissed.
- `page-states`: not-found, status and loading pages, browser tab titles, and the signed-in line on the public forms.
- `responsive-viewing`: what every page guarantees at phone width.

### Modified Capabilities

- `canvas-editing`: the context menu's presentation, keyboard and focus behaviour, disabled-item reasons, the note panel's container, the collapse badge control, root emphasis and edge focus.
- `canvas-layout`: nodes have a maximum width and wrap; layout uses the wrapped size.
- `chat-panel`: the panel header and close control, the drawer below 640 px, the 清空对话 confirmation in the shared dialog, and where chat failures are shown.
- `text-import`: the import dialog's title, focus and dismissal behaviour.
- `map-persistence`: the save status, the retry control and the leave warning.
- `map-library`: the row time label and the reuse of an untouched empty map.
- `provider-settings`: the settings page layout, field errors, the clear confirmation and the Ollama hint.
- `account-admin`: the reset confirmation.
- `naming-guard`: the guard rejects a CSS Module under `src/`.

## Impact

- **Dependencies (new):** `tailwindcss`, `@tailwindcss/postcss`, `postcss`, the shadcn CLI's runtime packages for the chosen flavour, `class-variance-authority`, a class-merge helper, `lucide-react`, `tw-animate-css` and `next-themes`. Each passes `pnpm licenses:check`.
- **Code:** every file under `src/components/` and the page files under `src/app/` change appearance; `src/components/ui/` is new; the nine `*.module.css` files are deleted by the end. `src/contexts/map/application/` gains the save-status state, the empty-map reuse rule and the wrapped-node size input to layout. No file under `src/contexts/account/`, `src/contexts/ai/`, `src/app/api/`, `src/app/server/`, `db/migrations/` or `src/proxy.ts` changes.
- **APIs:** none. `schemas/openapi.yaml` is unchanged.
- **Tests:** every e2e spec that addresses a control by role and name keeps passing or is revised with its spec delta; `e2e/context-menu.spec.ts` and `e2e/context-menu-focus.spec.ts` are rewritten for the new menu.
- **Gates:** vendored shadcn files live under `src/` and get no exemption: test pairing, 90% per-file coverage, knip and jscpd apply to them. The naming guard gains one rule, the CSS Module ban; it is declared in `constraints.yaml` and enforced by `.git-hooks/check-naming.sh`, both Critical Paths.
- **Later changes:** `m6-export-and-history` builds the export menu, version panel, empty states and password form on these components. `m6-intranet-release` adds the regression checklist that walks the finished UI.
