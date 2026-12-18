# Design

## Context

See `proposal.md` for the motivation and the owner's decisions.

- Styling today is nine CSS Modules under `src/components/` plus browser defaults. There is no global stylesheet, no PostCSS config and no shared control.
- Node colours are the only theme-aware styles: `MindNodeView.module.css` switches six tokens on `prefers-color-scheme`.
- The context menu is hand-written (`ContextMenu.tsx`) over a registry in `src/contexts/map/application/menu/menu.ts`. React Flow's `onNodeContextMenu` supplies the target node.
- A notice is one string in the editor store, rendered by `NoticeToast` as an in-flow `role="alert"` with a 关闭提示 button. It stays until dismissed or replaced.
- The autosave module knows whether a write is pending or failed but exposes only the failure, as a notice.
- Measured node sizes already feed `layoutForest`; an unmeasured node uses an estimate.
- Gates that apply to every new file under `src/`: a paired test, 90% per-file coverage, knip, jscpd, and the 400-line pull-request limit.
- On 2026-12-11 the shadcn/ui documentation offers three component flavours (Base UI, React Aria, Radix UI) and defaults to Base UI; Tailwind CSS is at major version 4 and is configured in CSS, with `@tailwindcss/postcss` as its PostCSS plugin; the shadcn dark-mode guide for Next.js uses `next-themes`.

## Goals / Non-Goals

**Goals:**

- One visual layer: every control a user can operate comes from a vendored shadcn component or is styled with the shared tokens.
- Behaviour that the owner did not ask to change keeps its spec and its e2e. A requirement changes only where the new component or a listed polish item changes what the user sees or does.
- Vendored components obey every gate. No exemption is added.
- Each surface migrates in one small pull request that leaves the suite green.
- The second and third M6 changes can build on the components without touching this change's files again.

**Non-Goals:**

- **A pixel-level visual specification.** Tokens and components are fixed here; per-screen composition is judged by the owner at acceptance.
- **Editing at phone width.** PRD §5 promises viewing only. Revive when the owner asks for mobile editing.
- **A toast queue.** One notice at a time, as today. Revive when two notices need to be visible together.
- **Per-user theme storage on the server.** The choice lives in the browser. Revive when a user asks for it to follow the account.
- **Theming the exported images.** Export belongs to `m6-export-and-history` and is always light.
- **Shortcuts, export, version history, the empty-state guides, the password rule, the AI truncation notice and the up-front "AI 未配置" state.** They belong to `m6-export-and-history`.
- **A shortcut help panel, a first-use tour, tables and links in chat replies, and an offset for detached floating nodes.** The owner cut them. Revive when a user asks.
- **Changing what any menu item does, any AI session rule, any API or any stored shape.**

## Decisions

### D1. Stack and flavour

- Tailwind CSS 4 through `@tailwindcss/postcss`, configured in one global stylesheet `src/app/globals.css`. No `tailwind.config` file.
- shadcn/ui through its CLI. `components.json` records one flavour for the whole app: the flavour the CLI selects by default when the foundation task runs (Base UI on 2026-12-11). Mixing flavours is not allowed.
- Vendored components live in `src/components/ui/` and keep the file names the CLI generates, so `shadcn diff` stays usable. This is the one place where a component file is not `PascalCase.tsx`. The adoption decision record states it, and the task that adds the first vendored file writes the exception into the `AGENTS.md` Naming rule (D17).
- The task that installs a package or adds a component reads the current Tailwind and shadcn documentation first. The commands in this document are the 2026-12-11 ones and are not a substitute.
- Alternative considered: hand-written tokens and controls on CSS Modules with no new dependency. The owner chose the stack TECH §2 already names.

### D2. Vendored components obey the gates

- A component is added by the task whose surface first uses it, never ahead of use, so knip never sees an unused export.
- The vendored file is trimmed to the parts and variants the app uses. Each file has a paired test that renders every remaining variant and exercises its keyboard behaviour through the DOM.
- A vendored file that cannot reach 90% coverage is trimmed further. An exemption would need its own decision record and is not part of this change.

### D3. Tokens

- `globals.css` defines semantic colour tokens as CSS variables for the light theme and for `.dark`: background, foreground, muted, border, ring, primary, destructive, info, warning, and the six node colours (red, orange, yellow, green, blue, purple) with a foreground each.
- Components use tokens only. A raw colour value outside `globals.css` is a review finding.
- The destructive, warning and info tokens colour the three notice levels (D11).
- The six node tokens keep their names; a stored map is unaffected.

### D4. Cutover

- **Expand.** The foundation tasks add Tailwind, the tokens, the theme provider and the first components. Tailwind's base reset reaches unmigrated screens at once: their controls lose browser-default chrome until their own task lands. That intermediate look is accepted; behaviour and e2e stay green.
- **Migrate.** One surface per task: the pull request that restyles a surface also removes that surface's CSS Module import. A surface never has both.
  - A module only that surface imports is deleted in the same pull request.
  - A module that several surfaces import is deleted by the task that removes its last import. There are two:
    - `list-page.module.css` is imported by the library, settings and admin page shells. The settings and admin form tasks move their shells off it; the library task is the last and deletes it.
    - `MindNodeView.module.css` is imported by the node view and by the old context menu, for its colour swatches. The node task moves the swatches to the token classes and deletes the module; the old menu view itself is replaced later.
  - A test that asserts a module's class names is revised in the pull request that deletes the module. There are two: `MindNodeView.test.tsx` with the node task, and `node-drag.test.tsx`, which asserts the class of `canvas-motion.module.css`, with the canvas motion task.
- **Contract.** The last migration task deletes the final CSS Module; the naming guard then rejects any `*.module.css` under `src/`.
- The adoption decision record carries the written cutover exception `AGENTS.md` requires for running two styling systems side by side, and names its end: the contract task. `docs/engineering/typescript-rules.md` forbids "mixing CSS systems"; the task that installs Tailwind adds a note there that the exception suspends the rule, and the contract task removes the note (D17).

### D5. Theme

- `next-themes` with the class strategy, default `system`, system detection on. The choice is stored by the library in the browser's local storage.
- The switch is a three-state control (浅色 / 深色 / 跟随系统) in the session menu and marks the current choice. A page that does not render the session menu (sign-in, registration, not-found, the map status pages) has no switch; it follows the stored choice or the system. Below 640 px the editor's session menu entries, the switch included, are in the header's overflow menu (D13).
- With 跟随系统 chosen, a system change while the page is open applies at once.
- The root element is marked to tolerate the theme class being set before hydration; no page renders in the wrong theme first.
- The canvas passes the resolved theme to React Flow's colour mode.
- Existing e2e that emulate `prefers-color-scheme` keep working, because the default is `system`.

### D6. Context menu

- The registry in `map/application/menu` stays the single source of items, labels, enablement and actions. It gains one optional field: the reason an item is disabled.
- The view is rebuilt on the shadcn menu component of the chosen flavour. The first menu task proves the opening path with a failing test: the menu opens at the pointer for the node React Flow reports, with items computed for that node. If the flavour's context-menu component cannot take its target that way, the task uses the same flavour's menu component anchored at the pointer. The spec holds either way.
- What changes for the user: a submenu opens as its own popup, placed as "Viewport" below states, and is marked with an arrow; a disabled item shows its reason as secondary text on the item, always visible, and as its accessible description.
- **Pinned keyboard and focus behaviour.** Focus enters the menu when it opens. Arrow keys move; Enter and Space activate an item or open a submenu; ArrowRight opens and ArrowLeft closes a submenu; Escape closes an open submenu and returns focus to its parent item, and closes the menu with focus back on the canvas otherwise. A press outside closes the menu and runs no item. After an item that has no focus target of its own runs, focus is on the canvas. Canvas shortcuts do nothing while the menu is open.
- **Viewport.** In a viewport of at least 640 × 480 px a submenu opens beside its parent item, and the menu and its submenus lie fully inside the viewport. In a smaller viewport, which `responsive-viewing` uses for 编辑备注 at 390 px, the menu and an open submenu each stay inside the viewport and scroll within themselves when they are taller than it, so every item stays reachable; a submenu may cover part of its parent menu.
- **Left to the component.** Tab, Home and End, wrap-around, typeahead, keys with modifiers or an IME composition, hover-open timing, which item is focused first, whether a disabled item can take focus, and whether an outside press also reaches what is under it. The specs do not pin these; the unit and e2e tests that pin them today are rewritten to what the component does.
- **Disabled reasons.** 添加兄弟节点 on a root: `根节点没有兄弟节点`. 删除 on the primary root: `主根不能删除`. 脱离为浮动节点 on the primary root: `主根不能脱离`; on a floating root: `已经是浮动节点`. AI 生长 and 导入文本…: `AI 未配置` when AI is unavailable, else `选中了多个节点` when more than one node is selected. 精简 with fewer than two children: `至少需要两个子节点`.
- The menu still does not open while an AI session runs, so no reason exists for that case.
- What does not change: the ten items and their order, which items are disabled where, item scope, the action each item runs, that a press on a disabled item or on padding changes nothing, and that a right-click on a focused inline title input opens the browser's own menu.

### D7. Note panel, chat panel, import dialog

- **Note panel.** At desktop width it stays a docked, non-modal side panel, rebuilt from the shared label and text area. Commit-on-blur and the note indicator are unchanged. Its phone-width form is in D13.
- **Chat panel.** At desktop width it stays docked beside the canvas. It gains a header with the title 对话 and a close button named 关闭对话, which closes the panel as the 对话 toggle does and moves focus to the canvas. 清空对话 confirms through the shared confirmation dialog (D14) with its existing sentence and the buttons 清空 and 取消; 取消 and Escape return focus to 清空对话. This replaces the inline confirmation region, so `chat-panel` "清空对话 clears the map's history after confirmation" has a delta.
- **Chat failures.** Where a failure shows is fixed when it happens: inside the panel above the input if the panel is open, as an editor notice if it is closed. The texts are unchanged. The in-panel failure has its own 关闭提示 control and stays until dismissed, replaced by a newer chat failure, or cleared by the next sent message; closing and reopening the panel keeps it. Two exceptions: session expiry is always an editor notice, and `ai-unavailable` with the panel open shows only the panel's existing unavailable state.
- **Import dialog.** A shared modal dialog titled `导入到「<target title>」`; a target with an empty title reads `导入到「未命名节点」`, and a long title is truncated in the visible title and whole in the accessible name. Escape and 取消 close it and it has no other close control; a press outside does not close it, so pasted text is not lost by a stray click. Focus returns to the canvas on every close, as today.
- **Inline title editor.** It takes the shared input's styling. Its behaviour, including the long-title and empty-title rules, is unchanged, so it has no spec delta.

### D8. Nodes

- **Wrapping.** A node's box, indicators included, is at most 280 px wide while its title is not being edited. A longer title wraps; a word longer than the line breaks anywhere; nothing is clipped. While the inline title editor is open the box follows the unchanged `canvas-editing` "Inline title editing" rules. The constant lives with the layout code in `map/application/layout`, the one place `m6-export-and-history` will read it from.
- **Layout.** `layoutForest` keeps using measured sizes. The estimate for an unmeasured node takes the maximum width into account, so the first layout of a long title is close to the measured one.
- **Roots.** The primary root and every floating root render heavier than other nodes.
- **Collapse control.** A node with children shows a toggle outside its title button: collapsed, it shows the hidden count and expands on activation; expanded, it shows a collapse mark while the node is selected or hovered and collapses on activation. It dispatches the same `update_node` as the menu item, one undo step, and is inert while tree editing is locked or a title is being edited. It is not nested inside the node's own button, sits outside the 280 px box, is operated by pointer only (it is not a Tab stop; keyboard users have the menu item), and does not change the selection. Showing or hiding the collapse mark moves no node.
- **Edges.** Edges are not focusable.

### D9. Editor header

- Order: back link, map title, save status, AI status, the header slot later features fill (export, versions), 对话, session menu.
- The title is one line and truncates with an ellipsis; its full text is its accessible name.
- **AI status.** A reserved slot shows `AI 正在生成…` and the existing 停止生成 control while any AI session runs, and is empty otherwise. Its width is reserved, so nothing in the header moves when a session starts or ends.
- **撤销并重试.** A `生成中断：` notice, the one raised when a Generate session fails after its first op and keeps a partial result as one undo step, carries a 撤销并重试 action. Activating it undoes that generation's step, restores the map title the generation replaced, fills the topic form with the failed topic, dismisses the notice and sends nothing. The action is on the notice only while that generation's step is the newest step of the undo history and has not been undone: it leaves the notice as soon as another undo step is added, the step is undone by Cmd/Ctrl+Z or the 撤销 control, or an AI session starts, and it does not return, also after a redo. A redo after 撤销并重试 restores the generated tree and leaves the title as it is, because the title is map metadata outside the undo history. `生成失败：` notices, a rolled-back generation, and Grow, Import and Chat failures carry no such action.

### D10. Save status

- The editor store exposes a save state: `saved`, `saving` or `failed`. It is `saving` whenever the map in the editor differs from the last stored map and no failure is current: an edit waiting for the save delay, a write in flight, an open undo group, or an AI session whose result is not stored yet. The last event decides: a failed write shows `failed` until the next write starts.
- The header shows 已保存, 保存中… or 保存失败. With 保存失败 it shows a 重试 control that writes the pending map now.
- The save-failure notice goes away in the pull request that shows the status, so a failed save always has exactly one visible signal; the status replaces it. A save refused because the session expired shows 保存失败 with 重试 beside the session-expiry notice, which keeps its text, its 重新登录 link and its clearing rule.
- Leaving by an in-app link while a save has failed still relies on the unmount flush alone; README keeps that limitation.
- While the state is `saving` or `failed`, leaving the page triggers the browser's leave confirmation. The existing flush on page hide and on unmount stays.

### D11. Notices

- A notice is still one string in the store; a level is added (`info`, `warning`, `error`), set where the notice is raised. Failure notices are `error`; the session-expiry notice and a refused action (`主根不能删除`) are `warning`; `精简完成：没有可精简的内容` is `info`. The level is exposed as a `data-level` attribute and by the matching token colour: `error` uses the destructive token, `warning` the warning token and `info` the info token (D3).
- A notice may carry one action: the existing 重新登录 link, or 撤销并重试 (D9).
- It renders as a fixed overlay at the top of the editor, built on the shared alert component. It takes no layout space, keeps `role="alert"` and its 关闭提示 control, and never disappears on a timer: it stays until dismissed, replaced, or cleared by the capability that raised it.
- Only editor notices are in scope. Alerts inside other pages keep their place.
- Alternative considered: a toast library. It auto-dismisses and is imperative, while the store's notice is declarative state that must survive until dismissed; an overlay over the existing state needs no new dependency.

### D12. Page states

- **Status layout.** One layout: a heading, one sentence and one action. The heading is the existing text; the action is the link 返回导图列表 except where stated.

  | Heading                    | Sentence                       | Action       |
  | -------------------------- | ------------------------------ | ------------ |
  | 找不到页面 (unknown route) | 链接可能有误，或页面已被移除。 | 返回导图列表 |
  | 找不到这张导图             | 它可能已被删除，或链接有误。   | 返回导图列表 |
  | 无法打开这张导图           | 导图数据无法读取。             | 返回导图列表 |
  | 此导图由更新版本创建       | 请刷新页面后重试。             | 返回导图列表 |
  | 无权访问                   | 当前账号不是管理员。           | 返回导图列表 |
  | 无法读取导图列表           | 请检查网络后重试。             | 重试         |

  重试 reads the list again; a second failure shows the same page; a refused session follows the `account-auth` redirect. `无法读取用户列表` on the admin page is not part of this layout and is unchanged.

- **Not-found page.** One page for every visitor: it reads no session and shows no session menu. A signed-out visitor reaches it only where `account-auth` answers 404 without a redirect, for example on a child path of the public `/native-auth/` namespace such as `/native-auth/login/child`. The link 返回导图列表 then leads to `/` and from there, by the ordinary redirect, to sign-in.
- **Loading.** One spinner-with-text component, used by route-level loading files and by in-page pending states.
- **Tab titles.** `登录 · MindSprout`, `注册 · MindSprout`, `导图列表 · MindSprout`, `模型设置 · MindSprout`, `管理后台 · MindSprout`, and `<map title> · MindSprout` in the editor, updated when the map's title changes, by a rename or by a generation. `/` and `/admin` keep their title in every state: loading, `无法读取导图列表`, `无权访问` and `无法读取用户列表`. The not-found page, and the editor route until a map is loaded (loading and every map status), show `MindSprout`.
- **Signed-in visitor on a public form.** The owner chose not to redirect (2026-12-11): a redirect would break signing in as another account in a second tab and same-account re-login, both required by `account-auth`. The sign-in and registration pages keep showing their form. When the browser holds a valid session they also show, above the form, `已登录为 <username>` and a link 进入导图库 to `/`. The page learns the session the way the session menu does; no server file changes.

### D13. Narrow screens

- One breakpoint at 640 px, and no other. A tablet in portrait is 640 px wide or wider and gets the desktop layout. Below 640 px:
  - no page scrolls horizontally at 390 px;
  - the editor header shows the back link, the truncated title, the save status and one overflow menu that holds every other header control, the theme switch included; while an AI session runs, 停止生成 also stays in the header row, because every AI mode requires the stop control to be visible for the whole session;
  - chat and note are full-width drawers, one at a time;
  - the note drawer never opens by selecting a node. It opens from 备注 in the overflow menu, enabled with exactly one node selected, and from the menu item 编辑备注, with focus in the note field; closing it keeps the selection;
  - while no drawer is open, a one-finger drag on blank canvas pans and a pinch zooms. React Flow already does both: the middle-button-only pan setting gates mouse buttons, not touches. So no configuration changes, and task 10.4 pins the gestures with touch e2e scenarios; rubber-band selection stays mouse-only.
- **What a drawer blocks.** A drawer is modal over the canvas area, which is the editor below the header row, and over nothing else. It does not cover the header row and leaves part of the canvas visible.
  - The canvas area outside the drawer is inert: nothing there can be selected, edited, panned or zoomed, no menu opens, and focus cannot reach it.
  - The header row stays visible and operable: the back link, the save status with 重试, the overflow menu and 停止生成. A session that runs while a drawer is open can therefore always be stopped, and the other drawer can be opened from the overflow menu.
  - The editor notice stays above the drawer and operable.
  - Alternative considered: a drawer modal over the whole page, as the import dialog is. It would make 停止生成 unusable during a session and leave no control that could switch drawers.
- **Drawer focus and closing.** Focus moves into the drawer when it opens, and Tab stays within the drawer, the header row and the notice. A drawer closes by its close control (关闭对话, 关闭备注), by Escape pressed inside it, by a press on the canvas area outside it, which does nothing else, and when the other drawer is opened from the overflow menu. A press on the header row or the notice is not a press outside. After the first three, focus is on the canvas. Choosing 对话 while the chat drawer is open closes it, as the toggle does; choosing 备注 while the note drawer is open leaves it open.
- **The note in its drawer.** Closing the note drawer by any path counts as leaving the note field, so typed text is committed as one undo step, as on blur. When a running session removes the node the drawer shows, the drawer closes and commits nothing.
- Nothing is removed at phone width; controls move into the overflow menu.

### D14. Forms and lists

- **Provider settings.** One field per row, a label above each field. Base URL and 模型 are marked required always, API Key while the protocol is Anthropic native; the mark is `*` in the label plus the input's required state, without native validation that would pre-empt the existing messages. A message raised before sending appears beside its field: the Base URL rule beside Base URL, `Anthropic 原生协议需要填写 API Key` beside API Key, a context length that is not a number beside 上下文长度（tokens）. Every message that comes from the server or from a connection test stays under the form. One field message shows at a time, in the existing order, and is cleared by the next submit. The messages themselves are unchanged.
- **Shared confirmation dialog.** 清除配置, the admin's 重置密码 and the chat panel's 清空对话 (D7) use one dialog with one behaviour. It is modal over the whole page and opens with focus inside it. It has the confirming button and 取消 and no other close control. 取消 and Escape close it, send nothing and return focus to the control that opened it. A press outside neither closes it nor sends anything. The confirming button runs the action once; where focus goes afterwards is not pinned, because 清空对话 is disabled while it clears and a reset opens the temporary-password dialog.
- **清除配置** confirms through that dialog: `确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型`, with 清除 and 取消.
- The admin **重置密码** confirms through the same dialog with its existing sentence and the buttons 重置 and 取消. The admin page stops using the browser's `confirm`.
- **Ollama hint.** `Ollama：填写部署服务器能访问到的地址（如 http://<主机>:11434/v1），Key 可留空；需要支持工具调用的模型`.
- **Library rows.** The time is shown as `更新于 <time>`.
- **Empty-map reuse.** 新建导图 opens the newest untouched map, as the owner decided. The library examines the listed maps titled 新导图, newest first, reading one at a time; a map with another title is never read. A map is untouched when its primary root has the default text, no children, no note and no colour, and the map has no floating roots. The first untouched map read is opened and nothing is created; maps below it are not read. When no listed map titled 新导图 is untouched, or as soon as a read fails for any reason, the library creates a map as today.
- **Chat history does not count.** A map whose only trace is a conversation is untouched and is reopened with that conversation. Nothing is lost, and counting the history would cost a second read for every map examined.
- Automation that creates two maps in a row without editing now gets one. The reuse task revises the e2e setups that need two 新导图 maps and checks the live specs and `scripts/native-*` for the same assumption; an edit under `scripts/native-*` carries the macOS arm64 evidence `development-navigation` requires.

### D15. Ownership

- `src/components/ui/`: vendored components. They import nothing from `src/contexts/`.
- `src/components/`: screens and composed controls.
- `src/contexts/map/application/`: the save state, the notice level, the menu registry's disabled reason, the node width constant, the estimate, and the empty-map test.
- `src/app/`: the global stylesheet, the theme provider, page titles, the not-found and loading files, and the signed-in line on the two public pages.
- No file under `src/contexts/account/`, `src/contexts/ai/`, `src/app/api/`, `src/app/server/`, `db/migrations/` or `src/proxy.ts` changes.

### D16. Tests

- A control keeps its role and accessible name wherever its behaviour is unchanged, so existing e2e locators hold.
- `e2e/context-menu.spec.ts` and `e2e/context-menu-focus.spec.ts` are rewritten with the menu tasks; their scenarios are the ones in the revised `canvas-editing` delta.
- Each migration task attaches a screenshot of its surface in both themes.
- The narrow-screen tasks each add their own e2e scenarios at a 390 px viewport: the pages, the editor header, the drawers and touch input.

### D17. Documentation and decisions

- Three decision records are proposed by the first task and implemented at archive:
  - adopting Tailwind CSS + shadcn/ui, with the flavour rule, the vendored-file naming, the no-exemption rule and the cutover exception;
  - full-site dark mode with the three-state switch;
  - replacing the hand-written components, naming what changes and what does not (D6, D7).
- TECH §2's style row names the flavour rule. README's Known Limitations drop the items this change fixes and add: editing is not supported at phone width.
- Each statement this change makes false is edited by the task that makes it false:
  - `docs/engineering/typescript-rules.md` "mixing CSS systems": a note that the adoption record's cutover exception suspends it, added by the task that installs Tailwind and removed by the contract task;
  - TECH §7's directory tree: `app/globals.css` with the task that adds it, and `components/ui/` with the task that adds the first vendored component;
  - `AGENTS.md` Naming: the exception for vendored files under `src/components/ui/`, with a link to the adoption record, by the task that adds the first vendored component;
  - `constraints.yaml`, the `AGENTS.md` "Code Canonicality → Enforcement" table and the enforcement index: the CSS Module ban, by the contract task. The naming guard reads its patterns from `constraints.yaml`, so the ban is declared there first.
- An `AGENTS.md` edit is a proposal the owner accepts before the merge, as `AGENTS.md` requires.

### Sketch seams under test

- **Vendored components through the DOM** (Testing Library in jsdom). This is the per-file coverage proof and the keyboard contract of each control.
- **The editor store with a fake repository.** It proves the save state transitions, the retry, the notice level and the undo-and-retry action. It already exists as the seam for autosave.
- **`layoutForest` and the size estimate as pure functions.** They prove the wrapped-size layout without a browser.
- **The menu registry as a pure function.** It proves enablement and disabled reasons without the view.
- **The library component with a fake repository.** It proves the empty-map reuse rule.
- **Playwright mock e2e**, the highest seam: the rewritten menu specs, the existing per-feature specs unchanged, one theme walk and the 390 px scenarios of the narrow-screen tasks. They are the only proof that the vendored components, the store and the pages work together.
- **The naming guard's own contract test** (`pnpm test:guardrails`) for the CSS Module ban.

## Not yet specified

- How each finished screen should be composed in detail: spacing, type scale, exact colour values. The owner judges this at acceptance, screen by screen; findings there become ordinary issues.

## Risks / Trade-offs

- **[The base reset changes unmigrated screens in the middle of the migration.]** → Accepted (D4). The foundation and the first surfaces land close together; e2e proves behaviour throughout.
- **[Replacing the menu can reintroduce the focus bugs fixed in `menu-pointer-focus`.]** → The pointer-focus requirement stays binding and its e2e is rewritten before the view is replaced.
- **[A vendored component cannot reach the coverage gate.]** → Trim it (D2). No exemption.
- **[Dark mode doubles the visual surface.]** → Tokens only (D3); each migration task shows both themes.
- **[The default shadcn flavour changes between tasks.]** → `components.json` fixes the flavour at the foundation task; later tasks follow the file, not the documentation default.
- **[Base UI is younger than Radix.]** → The owner's decision was shadcn; the flavour is the vendor default. Component behaviour is pinned by the paired tests and e2e.
- **[A theme class set before hydration can cause a mismatch warning.]** → The root element is marked to tolerate it (D5); the e2e console-error check covers it.
- **[The leave confirmation fires during the save delay.]** → Intended: an edit made in the last moment is not yet stored. E2e specs that reload right after an edit must wait for 已保存 or accept the confirmation; the leave-confirmation task names and revises them.
- **[Empty-map reuse changes what repeated creation does for scripts.]** → D14 names the checks.
- **[The empty-map search reads every listed map titled 新导图 until one is untouched.]** → A generation or a rename gives a map another title, so the candidates are the maps a user edited by hand and never renamed. The reads happen on one click and stop at the first untouched map or the first failure. No list API change; if the reads become noticeable, a later change adds an emptiness flag to the list.
- **[A drawer that is modal over the canvas only is not the vendored drawer's default.]** → The drawer task proves it with failing tests first: the header row operable, the canvas inert, and 停止生成 working with each drawer open.

## Migration Plan

- Order: decision records, foundation (expand), surfaces (migrate), contract. `tasks.md` gives the edges.
- Every task is one pull request and leaves `pnpm check` green.
- Rollback is `git revert` of a surface's pull request, which restores its CSS Module. The foundation can be reverted only before a surface depends on it.
- No data migration. A stored theme choice that later code does not understand falls back to `system`.

## Open Questions

- Which menu component of the chosen flavour carries the node menu (D6). The first menu task answers it; the spec and the task list do not depend on the answer.
