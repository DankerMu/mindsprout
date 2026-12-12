# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D15:

- Vendored components live in `src/components/ui/` and import nothing from `src/contexts/`.
- Screens and composed controls live in `src/components/`.
- The save state, the notice level, the menu registry's disabled reason, the node width constant, the size estimate and the empty-map test live in `src/contexts/map/application/`.
- The global stylesheet, the theme provider, page titles, the not-found and loading files and the signed-in line live in `src/app/`.
- No task edits `src/contexts/account/`, `src/contexts/ai/`, `src/app/api/`, `src/app/server/`, `db/migrations/` or `src/proxy.ts`.

**Read the vendor documentation first.** A task that installs a package or adds a vendored component reads the current Tailwind CSS and shadcn/ui documentation before writing code, and follows `components.json` for the flavour (design D1).

**Vendored components.** A component arrives with the task whose surface first uses it. The vendored file is trimmed to the parts and variants the app uses and ships a paired test that renders every remaining variant and exercises its keyboard behaviour (design D2). No gate exemption is added.

**One surface, one styling system.** A task that restyles a surface deletes that surface's CSS Module in the same pull request (design D4).

**Behaviour stays.** A control keeps its role and accessible name unless the task's spec delta changes it. An existing e2e spec that fails after a restyle is a regression, not a spec to rewrite; the only rewritten specs are the two context-menu specs (7.8) and the scenarios a delta of this change revises.

**Tests and docs.**

- TDD is required, and coverage is at least 90% per file. Every new `src/**` file ships its paired test.
- Each task lands the docs that its own work makes stale. Its verify clause names those doc lines.
- A task with a user-visible change adds one changeset.
- A task that adds a dependency carries the dependency justification line in its PR and passes `pnpm licenses:check` and `pnpm exec knip`.
- **Critical Paths.** 11.1 edits `.git-hooks/` and attaches `pnpm test:guardrails` evidence. No other task touches a Critical Path.

**Diff size.** Every task is planned to fit the 400-line limit. 7.8 is the one atomic replacement expected to exceed it; its PR carries `diff-limit-exempt` with the justification that the old menu view and its tests are deleted in the pull request that adds the new one.

**Verification tiers.**

| Tier       | What it is                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------------- |
| unit       | Vitest in node or jsdom; the per-file coverage gate.                                           |
| e2e        | `pnpm e2e` or `pnpm verify-ui "<title>"` (Playwright, own server and database, mock provider). |
| evidence   | A screenshot in `.run/ui-evidence/` of the task's surface in the light and the dark theme.     |
| guardrails | `pnpm test:guardrails`.                                                                        |

Every surface task verifies with unit, e2e and evidence, and reports zero console errors.

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. A task's verify clause covers every scenario of the requirements mapped to it. 1.1 has no row: it is documentation. Three `ui-foundation` scenarios are review-only and say so: the recorded flavour, a raw colour in a component, and the absence of an exemption.

**Ordering.** Every edge below is a real dependency:

1. These have no prerequisites: 1.1.
2. Foundation: 2.1 needs 1.1. 2.2 and 2.3 need 2.1.
3. Page states: 3.1 needs 2.1. 3.2 needs 2.2. 3.3 and 3.4 need 1.1.
4. Account surfaces: 4.1 and 4.2 need 2.2. 4.3 needs 4.1. 4.4 needs 4.3. 4.5 needs 4.4.
5. Library: 5.1 needs 3.2 and 4.5. 5.2 needs 5.1.
6. Editor chrome:
   - 6.1 needs 2.2.
   - 6.2 needs 1.1.
   - 6.4 needs 2.2.
   - 6.3 needs 6.2 and 6.4.
   - 6.5 needs 6.1.
   - 6.6 needs 4.1.
7. Canvas:
   - 7.1, 7.4 and 7.7 need 1.1.
   - 7.2 needs 2.3 and 7.1.
   - 7.3, 7.5 and 7.6 need 7.2; 7.6 also needs 4.1.
   - 7.8 needs 2.2 and 7.2.
   - 7.9 needs 7.7 and 7.8.
   - 7.10 needs 6.6.
8. Chat and import: 8.1 needs 6.6. 8.2 needs 4.4. 8.3 needs 6.1 and 8.2.
9. Theme: 9.1 needs 3.2, 4.2, 4.5, 5.1, 6.1, 6.4, 6.6, 7.2, 7.5, 7.8, 7.10, 8.1 and 8.2. 9.2 needs 9.1.
10. Narrow screens: 10.1 needs 3.2, 4.1, 4.3, 4.5, 5.1 and 6.4. 10.2 needs 6.3. 10.3 needs 7.10, 8.2 and 10.2.
11. Contract: 11.1 needs 4.2, 5.1, 6.4, 6.6, 7.2, 7.5, 7.10, 8.1 and 8.2. 11.2 needs every other task.

## 1. Decisions

- [ ] 1.1 Add the proposed decision records (design D17).
  - Three records in `decisions/proposed/`, each with the next free number, following `.claude/skills/decision-record-lifecycle/SKILL.md` including the supersession search:
    - adopting Tailwind CSS + shadcn/ui: one flavour recorded in `components.json`, vendored files keep the generated names, vendored files get no gate exemption, and the cutover exception for two styling systems with its end (11.1);
    - full-site dark mode with the three-state switch;
    - replacing the hand-written components: what changes and what does not (design D6, D7).
  - TECH §2 style row: Tailwind CSS + shadcn/ui, the flavour rule, a link to the adoption record.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; content evidence names the supersession-search result.

Suggested fixture level: none - decision records and one documentation row; the checks are the decisions and docs gates.
Minimal mergeable slice: atomic - one task; the three records cite each other and land together.

## 2. Foundation

- [ ] 2.1 Install Tailwind CSS and add the global stylesheet with the tokens (design D1, D3).
  - `tailwindcss`, `@tailwindcss/postcss` and `postcss`; a PostCSS config; `src/app/globals.css` imported by the root layout.
  - Tokens as CSS variables for the light theme and for `.dark`: background, foreground, muted, border, ring, primary, destructive, and the six node colours with a foreground each.
  - No surface is restyled. Unmigrated screens lose browser-default chrome through the base reset (design D4).
  - Verify (e2e): the complete `pnpm e2e` passes unchanged; `pnpm build` passes; `pnpm dev` hot-reloads a stylesheet edit.
  - Verify: `pnpm licenses:check` and `pnpm exec knip` pass; evidence shows the library page with the token background in both themes.
- [ ] 2.2 Initialise shadcn/ui and add the button with its first consumer (design D1, D2).
  - `components.json` with the CLI's default flavour; the class-merge helper beside the components; the vendored button trimmed to the variants used.
  - First consumer: the history toolbar's 撤销 and 重做 buttons. Their names and disabled rules are unchanged.
  - Verify (unit, jsdom): every remaining button variant; disabled state; activation by Enter and Space.
  - Verify (e2e): `pnpm verify-ui "undo-redo"`; `pnpm licenses:check` and `pnpm exec knip` pass.
- [ ] 2.3 Add the theme provider (design D5).
  - `next-themes` with the class strategy, default `system`, system detection on; the root element tolerates the pre-hydration class. No switch yet.
  - An unknown stored value falls back to following the system.
  - Verify (unit, jsdom): system dark sets the dark class; a stored `dark` or `light` wins over the system; an unknown stored value follows the system.
  - Verify (e2e): with `prefers-color-scheme: dark` emulated the document has the dark class before first paint and the console has no hydration warning.

Suggested fixture level: expanded - 2.1 and 2.2 change project setup and add dependencies that every later task builds on; 2.3 adds state persisted in the browser.
Minimal mergeable slice: 2.1 - the stylesheet and tokens are green alone with the whole e2e suite unchanged; 2.2 and 2.3 are independent additions on top.

## 3. Page states

- [ ] 3.1 Add the loading presentation and the route-level loading files (design D12).
  - One loading component (spinner with text) used by the route-level loading files and by the in-page pending states that render bare text today (`正在打开…`, `正在加载导图…`, `正在读取用户列表`). The texts are unchanged.
  - Verify (unit, jsdom): the component's text and status role; each in-page pending state renders it.
  - Verify (e2e): `pnpm verify-ui "map-library"` and `pnpm verify-ui "map-editor"` pass.
- [ ] 3.2 Add the status layout and the not-found page (design D12).
  - One status layout: a heading, one sentence and one action, with the rows of the design D12 table. The map status pages (找不到这张导图, 无法打开这张导图, 此导图由更新版本创建), the admin page's 无权访问 and the editor route's error file use it with the link 返回导图列表. `无法读取用户列表` stays as it is.
  - An app-level not-found page: 找不到页面, its sentence and the link. A signed-out visit to an unknown route still follows the `account-auth` redirect.
  - Verify (unit, jsdom): each of the five rows this task owns, with its heading, sentence and action.
  - Verify (e2e): signed in, an unknown route shows the localized page and its link opens the library; signed out, it redirects to sign-in; an unknown map id shows the status layout; `e2e/account-admin.spec.ts` passes unchanged; evidence in both themes.
- [ ] 3.3 Set the browser tab titles (design D12).
  - `登录 · MindSprout`, `注册 · MindSprout`, `导图列表 · MindSprout`, `模型设置 · MindSprout`, `管理后台 · MindSprout`; the editor shows `<map title> · MindSprout` and follows every title change. `/` and `/admin` keep their title in every state; the not-found page and the editor route before a map is loaded show `MindSprout`.
  - Verify (unit, jsdom): the editor title after load, after a rename and after a generation that names the map.
  - Verify (e2e): each page's title; an unknown route, an unknown map id and a map still loading show `MindSprout`; the editor title after renaming the map from the library and reopening.
- [ ] 3.4 Tell a signed-in visitor on the public forms that they are signed in (design D12).
  - `/login` and `/register` keep showing their form. With a valid session they also show `已登录为 <username>` and the link 进入导图库 above it. No redirect.
  - Verify (unit, jsdom): the line with and without a session, and after a failed session read.
  - Verify (e2e): signed in, both pages show the line and the link opens the library; signed out, neither shows it; `e2e/account-auth.spec.ts` passes unchanged.

Suggested fixture level: compact - isolated presentation components and page metadata; 3.4 reads the session through the existing session endpoint and changes no auth rule.
Minimal mergeable slice: 3.1 - the loading component replaces bare text and is green alone; 3.2, 3.3 and 3.4 are independent of it and of each other.

## 4. Account surfaces

- [ ] 4.1 Restyle the sign-in and registration forms on the shared input, label and button.
  - Adds the vendored input and label. The forms keep their native form semantics and every `account-auth` behaviour (early input, pre-hydration submission, the links between the two forms).
  - Verify (unit, jsdom): the input and label variants; the form's existing tests pass unchanged.
  - Verify (e2e): `e2e/account-auth.spec.ts` and `e2e/account-auth-native.spec.ts` pass unchanged; evidence in both themes.
- [ ] 4.2 Restyle the session menu.
  - Tailwind and tokens; `SessionMenu.module.css` is deleted. The username, the links and 退出登录 keep their names and behaviour.
  - Verify (e2e): `e2e/session.spec.ts` passes unchanged; evidence in both themes.
- [ ] 4.3 Lay out the provider settings form one field per row with field errors (design D14).
  - A label above each field. Base URL and 模型 are marked required always, API Key while the protocol is Anthropic native. A message raised before sending appears beside the field named in `provider-settings` "Settings page"; server and connection-test messages stay under the form. One field message shows at a time, in the existing order, and the next submit clears it. The messages are unchanged.
  - Verify (unit, jsdom): every message at its place; the required marks for both protocols; two invalid fields show only the first message; the next submit clears it; the existing form tests pass.
  - Verify (e2e): `pnpm verify-ui "provider-settings"`; evidence in both themes.
- [ ] 4.4 Confirm 清除配置 through the shared confirmation dialog and rewrite the Ollama hint (design D14).
  - Adds the vendored confirmation dialog. 清除配置 opens it with the sentence of design D14 and the buttons 清除 and 取消; 取消 changes nothing; 清除 clears as today.
  - The hint reads `Ollama：填写部署服务器能访问到的地址（如 http://<主机>:11434/v1），Key 可留空；需要支持工具调用的模型`.
  - Verify (unit, jsdom): the dialog's focus trap, Escape, cancel and confirm; clear after confirm; nothing sent after cancel; the hint text.
  - Verify (e2e): `pnpm verify-ui "provider-settings"`.
- [ ] 4.5 Restyle the admin user list and confirm the reset through the shared dialog (design D14).
  - The reset confirmation keeps its sentence, which names the account, has the buttons 重置 and 取消, and stops using the browser's `confirm`; 取消 sends nothing.
  - Verify (unit, jsdom): 重置 and 取消; the account name in the dialog.
  - Verify (e2e): `e2e/account-admin.spec.ts` passes with its confirmation step revised to the dialog; evidence in both themes.

Suggested fixture level: compact - presentation changes over unchanged account behaviour; no file under `src/contexts/account/` or `src/app/api/` changes, and the auth e2e specs pass unchanged.
Minimal mergeable slice: 4.1 - the two public forms restyle alone and bring the input and label; 4.2 is independent; 4.3, 4.4 and 4.5 follow in order.

## 5. Library

- [ ] 5.1 Restyle the library list, label the row time and give the list failure a retry (design D12, D14).
  - Rows show `更新于 <time>` and keep the machine-readable timestamp. A failed list read shows the status layout with 重试, which reads the list again.
  - `list-page.module.css` is deleted; the admin and settings pages already use the shared layer.
  - Verify (unit, jsdom): the row label; the failure state; a retry that succeeds; a retry that fails again shows the same page; a retry refused for an expired session follows the `account-auth` redirect.
  - Verify (e2e): `e2e/map-library.spec.ts` passes; evidence in both themes.
- [ ] 5.2 Reuse an untouched empty map on 新建导图 (design D14).
  - The empty-map test is a pure function in `map/application`: title 新导图, the primary root has the default text, no children, no note and no colour, and the map has no floating roots.
  - 新建导图 reads the newest listed map when its title is 新导图 and opens it when the test passes; otherwise, and when the read fails, it creates a map as today.
  - Revise the e2e setups that need two 新导图 maps. Check `e2e/ai-live*.spec.ts` and `scripts/native-*` for a create-twice assumption; an edit under `scripts/native-*` carries the macOS arm64 evidence of `development-navigation` "Native-surface changes carry local macOS arm64 qualification".
  - Verify (unit): the pure test over an untouched map, a renamed one, one with a child, one with a floating root, one with an edited root text, one with a root note and one with a root colour.
  - Verify (unit, fake repository): reuse opens the existing map and writes nothing; every other case creates, a failed read included.
  - Verify (e2e): two activations of 新建导图 with no edit in between leave one 新导图 in the library; `e2e/map-library.spec.ts` passes.

Suggested fixture level: compact - a list restyle and one client-side rule over the existing repository port; no stored shape changes.
Minimal mergeable slice: 5.1 - the restyle merges alone; 5.2 adds the reuse rule on the same component.

## 6. Editor chrome

- [ ] 6.1 Give notices a level and render them as an overlay (design D11).
  - The store's notice gains a level set where it is raised: failures `error`, session expiry and `主根不能删除` `warning`, `精简完成：没有可精简的内容` `info`. A notice carries at most one action; the existing 重新登录 link is the first.
  - The overlay is built on the vendored alert, is fixed at the top of the editor, takes no layout space, exposes the level as `data-level`, keeps `role="alert"` and the 关闭提示 control, and has no timer. The in-flow notice component is deleted.
  - Verify (unit): every existing notice source sets the level of design D11.
  - Verify (unit, jsdom): each level's `data-level`; the action; dismissal; replacement by a newer notice; clearing by the capability that raised it; no disappearance after a long fake-timer advance.
  - Verify (e2e): the canvas keeps its position when a notice appears and when it is dismissed; `e2e/node-grow.spec.ts` and `e2e/topic-generation.spec.ts` pass unchanged.
- [ ] 6.2 Expose the save state in the editor store (design D10).
  - `saved`, `saving` (the editor's map differs from the last stored one and no failure is current: a waiting edit, a write in flight, an open undo group, an AI session) and `failed`; a retry action that writes the pending map now. The save-failure notice is no longer raised. A save refused for an expired session is `failed` and the session-expiry notice still shows.
  - Verify (unit, fake repository): every transition, including a failure followed by a newer successful save, a retry that fails again, and the rule of `map-persistence` "Save failures are visible" for which save clears a failure.
- [ ] 6.3 Show the save status in the header and confirm leaving with unsaved changes (design D10).
  - 已保存, 保存中… or 保存失败 with 重试. While the state is `saving` or `failed` the page registers the browser's leave confirmation. The flush on page hide and on unmount stays.
  - README Known Limitations: the immediate-reload sentence names the leave confirmation; the limitation stays disclosed, as `map-library` "Published canvas limitations" requires.
  - E2e specs that reload right after an edit accept the leave confirmation.
  - Verify (unit, jsdom): each status; 重试 calls the action; the leave handler is registered only in the two unsaved states; 返回导图列表 after a failed save registers no confirmation and flushes on unmount.
  - Verify (e2e): an edit shows 保存中… then 已保存; with writes failing the status is 保存失败 and 重试 recovers after writes succeed; `e2e/map-editor.spec.ts` passes with its save-failure assertions revised to the status.
- [ ] 6.4 Lay out the editor header (design D9).
  - Order: back link, title, save status, AI status, the header slot, 对话, session menu. The title is one line with an ellipsis and its full text as accessible name.
  - The AI status slot has a reserved width, shows `AI 正在生成…` with the existing 停止生成 control while any AI session runs, and is empty otherwise.
  - `EditorView.module.css` is deleted.
  - Verify (unit, jsdom): the order; the slot's content for each session kind and when idle; the title's accessible name is the full title.
  - Verify (e2e): the header's other controls keep their position when a generation starts and ends; a 200-character title stays on one line; evidence in both themes.
- [ ] 6.5 Offer 撤销并重试 after a generation fails past its first op (design D9).
  - A `生成中断：` notice carries the action. It undoes that generation's step, restores the map title the generation replaced, fills the topic form with the failed topic, dismisses the notice and sends nothing. The action leaves the notice when another undo step is added or an AI session starts. `生成失败：` notices, a rolled-back generation, and Grow, Import and Chat failures carry no action.
  - Verify (unit, fake `AiSource`): the action is present only on a `生成中断：` notice; it restores the empty map and the earlier title; the topic is filled; the notice is gone; nothing is sent; a new undo step and a started session each remove the action; a rolled-back generation has none; a redo afterwards restores the tree and keeps the title.
  - Verify (e2e): a mock mid-stream failure, then 撤销并重试, then 生成 succeeds.
- [ ] 6.6 Restyle the topic form on the shared input, text area and button.
  - Adds the vendored text area. `TopicForm.module.css` is deleted. Both modes keep their rules.
  - Verify (unit, jsdom): the text area; the form's existing tests pass unchanged.
  - Verify (e2e): `e2e/topic-generation.spec.ts` and `e2e/text-import.spec.ts` pass unchanged; evidence in both themes.

Suggested fixture level: expanded - 6.2 changes shared editor state that autosave and every AI session touch, and 6.3 changes what the user is told about unsaved data.
Minimal mergeable slice: 6.2 - the save state is store-only and green against the fake repository with no view; 6.1, 6.4 and 6.6 are independent surfaces; 6.3 joins 6.2 and 6.4; 6.5 follows 6.1.

## 7. Canvas

- [ ] 7.1 Add the node width limit to the layout inputs (design D8).
  - The 280 px constant lives with the layout code. The size estimate for an unmeasured node wraps at that width.
  - Verify (unit): the estimate for a short title, a title that wraps to two and to five lines, and one unbroken long word; `layoutForest` with wrapped sizes keeps same-depth boxes apart; the determinism test passes.
- [ ] 7.2 Restyle the node: tokens, wrapping, root emphasis, class-based theme (design D3, D8).
  - A node is at most 280 px wide, wraps its title and breaks an overlong word. Roots render heavier. The six colours come from the tokens and follow the theme class. The canvas passes the resolved theme to React Flow.
  - `MindNodeView.module.css` is deleted.
  - Verify (unit, jsdom): the class set for each colour, for a root and for a non-root.
  - Verify (e2e): a 120-character title is at most 280 px wide with its note indicator inside the box, and its column does not widen past it; a node gains the emphasis when detached and loses it on undo; the swatch-matches-node scenario of `canvas-editing` passes in both themes; `e2e/large-map.spec.ts` passes; evidence in both themes.
- [ ] 7.3 Make the collapse badge a toggle control (design D8).
  - Outside the node's title button and its 280 px box; pointer-only, not a Tab stop; does not change the selection. Collapsed: the hidden count, expands on activation. Expanded with children: a collapse mark while the node is selected or hovered, collapses on activation. One `update_node`, one undo step, inert while tree editing is locked or a title is being edited.
  - The e2e assertion that a click on the collapsed indicator does nothing is reversed, as `canvas-layout` "Collapsed nodes hide their subtree" now states.
  - Verify (unit, jsdom): both states; activation dispatches once; inert during a session and during a title edit; no button nested in a button; not a Tab stop; outside the node box; the selection is unchanged.
  - Verify (e2e): click to collapse and to expand; one undo restores; no node moves when the collapse mark appears.
- [ ] 7.4 Take edges out of the keyboard focus order (design D8).
  - Verify (e2e): from the canvas, Tab never lands on an edge; the red run on `main` shows it does.
- [ ] 7.5 Move the canvas motion styles to the shared layer.
  - The layout transition and the new-node fade keep their behaviour (`canvas-layout` "Layout changes animate and new nodes fade in"). `canvas-motion.module.css` is deleted.
  - Verify (e2e): `e2e/canvas-motion.spec.ts` and `e2e/single-node-drag.spec.ts` pass unchanged.
- [ ] 7.6 Give the inline title editor the shared input's styling (design D7).
  - Behaviour is unchanged.
  - Verify (e2e): `e2e/inline-title.spec.ts` passes unchanged; evidence in both themes.
- [ ] 7.7 Add the disabled reason to the menu registry (design D6).
  - An item may state why it is disabled. The reasons are the ones listed in `canvas-editing` "Context menu"; an item disabled only because an AI session runs has none, since the menu does not open then.
  - Verify (unit): every listed case returns its reason, in the stated priority for the AI items; an enabled item and the session-only case return none.
- [ ] 7.8 Rebuild the context menu view on the shared menu component (design D6).
  - Atomic replacement: the old view and its tests are deleted in this pull request. The registry is unchanged.
  - The menu opens at the pointer for the node React Flow reports. Submenus open as their own popup beside the parent item and are marked with an arrow. The pinned keyboard and focus behaviour is the list in design D6; what D6 leaves to the component is asserted as the component does it.
  - `e2e/context-menu.spec.ts` and `e2e/context-menu-focus.spec.ts` are rewritten first and fail against the old view where the behaviour changes.
  - Verify (unit, jsdom): the vendored menu's variants and keyboard; the ten items in order for a tree node, the primary root and a floating root; the colour swatches and names.
  - Verify (e2e): the two rewritten specs; `e2e/node-grow.spec.ts` and `e2e/text-import.spec.ts` pass with only their menu-opening steps touched; evidence of the open menu and a submenu in both themes.
- [ ] 7.9 Show the reason on disabled menu items (design D6).
  - The reason is visible secondary text on the item and its accessible description; it is not part of the item's accessible name.
  - Verify (unit, jsdom): each disabled item shows its reason and exposes it as its description; the accessible name is unchanged.
  - Verify (e2e): the primary root's 删除 and a multi-selection's AI 生长 show their reasons.
- [ ] 7.10 Rebuild the note panel on the shared label and text area (design D7).
  - Docked and non-modal at desktop width. Commit-on-blur and the note indicator are unchanged. `NotePanel.module.css` is deleted.
  - Verify (unit, jsdom): the panel's existing tests pass unchanged.
  - Verify (e2e): the note scenario of `e2e/canvas-editing.spec.ts` passes unchanged; evidence in both themes.

Suggested fixture level: expanded - 7.2 changes the size every layout is computed from, and 7.8 replaces a shared entry point whose focus handling regressed before (`menu-pointer-focus`).
Minimal mergeable slice: 7.1 - the constant and the estimate are pure and green alone; 7.4 and 7.7 are independent leaves; 7.2 follows 7.1; 7.3, 7.5 and 7.6 follow 7.2; 7.8 is atomic by itself; 7.9 follows 7.7 and 7.8; 7.10 is independent of the menu.

## 8. Chat and import

- [ ] 8.1 Rebuild the import dialog on the shared dialog (design D7).
  - Adds the vendored dialog. Modal, titled `导入到「<target title>」`. Escape and 取消 close it; a press outside does not. Focus returns to the canvas on every close. `ImportDialog.module.css` is deleted.
  - Verify (unit, jsdom): the dialog's focus trap and Escape; the title for a target, for an empty title (`导入到「未命名节点」`) and for a long title (truncated, whole accessible name); no close control besides 取消; an outside press keeps the dialog and its text; the existing focus tests pass.
  - Verify (e2e): `e2e/text-import.spec.ts` passes with the dialog locator revised; evidence in both themes.
- [ ] 8.2 Give the chat panel a header and the shared confirmation (design D7).
  - A header with the title 对话 and a close button named 关闭对话 that closes the panel as the 对话 toggle does and moves focus to the canvas. 清空对话 confirms through the shared confirmation dialog. `ChatPanel.module.css` is deleted.
  - Verify (unit, jsdom): close from the header during and outside a session, with focus on the canvas afterwards; confirm and cancel of clearing; the existing panel tests pass.
  - Verify (e2e): `e2e/chat-panel.spec.ts` passes with the confirmation step revised; evidence in both themes.
- [ ] 8.3 Show chat failures inside the open panel (design D7).
  - Where a failure shows is fixed when it happens: above the input with the panel open, an editor notice with it closed. The texts are unchanged. The in-panel failure has a 关闭提示 control and is cleared by the next sent message. Session expiry stays an editor notice; `ai-unavailable` with the panel open shows only the unavailable state.
  - Verify (unit, fake `AiSource`): each failure code with the panel open and closed; dismissal; replacement by a newer chat failure; clearing on the next send; persistence across closing and reopening; the two exceptions.
  - Verify (e2e): a mock chat failure with the panel open shows in the panel and raises no editor notice.

Suggested fixture level: compact - presentation changes over unchanged session rules; the import and chat e2e specs keep their behaviour assertions.
Minimal mergeable slice: 8.1 - the import dialog is independent of the chat panel and green alone; 8.2 and then 8.3 follow on the chat panel.

## 9. Theme

- [ ] 9.1 Add the three-state theme switch to the session menu (design D5).
  - 浅色 / 深色 / 跟随系统, with the current choice marked. The choice applies at once on every page and survives a reload and a sign-out. A page without the session menu has no switch.
  - Verify (unit, jsdom): each choice sets the class and the stored value and is marked; 跟随系统 follows a system change while the page is open.
  - Verify (e2e): choose 深色 with the system in light, reload, the page is dark before first paint; the canvas and an open menu are dark; the sign-in page and an unknown route are dark and show no switch; a fresh browser context follows the system.
- [ ] 9.2 Add the theme walk.
  - One e2e spec that visits every page and the editor's panels, menu and dialogs in both themes and asserts the page background and foreground come from the tokens.
  - Verify (e2e): the spec passes; its screenshots are the change's dark-mode evidence.

Suggested fixture level: compact - a browser-local preference over the provider added in 2.3; no server state.
Minimal mergeable slice: 9.1 - the switch is green alone once every surface uses the tokens; 9.2 is a test-only task after it.

## 10. Narrow screens

- [ ] 10.1 Make the pages fit a 390 px viewport (design D13).
  - Sign-in, registration, library, editor, settings, admin, the not-found page and the status pages do not scroll horizontally at 390 px. The narrow layout applies at 639 px and not at 640 px.
  - Verify (e2e): one spec at a 390 px viewport asserts no horizontal overflow on each page; the library at 639 px and at 640 px shows the narrow and the desktop layout; evidence.
- [ ] 10.2 Collapse the editor header below 640 px (design D13).
  - The back link, the truncated title, the save status and one overflow menu holding every other header control; 停止生成 stays in the header row while an AI session runs. Adds the vendored dropdown menu if the header is its first consumer.
  - Verify (unit, jsdom): the overflow menu lists every moved control and each works; 停止生成 is outside the menu during a session.
  - Verify (e2e): at 390 px the header is one row, 对话 opens from the overflow menu, and a running generation, Grow, import and chat can each be stopped from the header.
- [ ] 10.3 Open chat and note as full-width drawers below 640 px (design D7, D13).
  - Adds the vendored drawer. Above the breakpoint both stay docked. Below it both are modal and one at a time, close by Escape, an outside press or their close control (关闭对话, 关闭备注). This task adds 备注 to the overflow menu, enabled with exactly one node selected; the note drawer opens from it and from 编辑备注, never by selecting a node, and keeps the selection when closed.
  - Touch: a one-finger drag on blank canvas pans and a pinch zooms; rubber-band selection stays mouse-only.
  - Verify (unit, jsdom): the drawer's focus handling and dismissal; opening one drawer closes the other.
  - Verify (unit, jsdom): 备注 is disabled with no node or several nodes selected.
  - Verify (e2e): at 390 px each opens over the canvas at full width and closes each way; the note drawer opens from 备注 and from 编辑备注 and closing keeps the selection; selecting a node opens no drawer; a touch drag pans and selects nothing; a pinch zooms; at desktop width `e2e/chat-panel.spec.ts` passes unchanged.

Suggested fixture level: compact - layout rules behind one breakpoint; desktop behaviour is pinned by the unchanged specs.
Minimal mergeable slice: 10.1 - the page fixes are independent of the editor; 10.2 and 10.3 are independent of each other.

## 11. Contract and documentation

- [ ] 11.1 Reject CSS Modules under `src/` (design D4).
  - The naming guard fails on any `*.module.css` under `src/`. This task lands only after the last module is deleted.
  - Docs: the enforcement index row for the naming guard; the `naming-guard` spec's Purpose line names the third class of rejection at archive (11.2).
  - Verify (guardrails): `pnpm test:guardrails` with cases that a staged `src/x.module.css` is rejected, that writing one is rejected at write time, and that a stylesheet outside `src/` and `src/app/globals.css` are accepted; `find src -name '*.module.css'` prints nothing.
- [ ] 11.2 Implement the decision records, close the docs and archive the change.
  - Move the three records to `decisions/implemented/`. README Known Limitations: remove the items this change fixes; add that editing is not supported at phone width. TECH §2 states the final flavour.
  - Edit the Purpose lines a delta cannot change: `chat-panel` (the panel is a drawer below 640 px) and `naming-guard` (CSS Modules under `src/`).
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; README states that editing is not supported at phone width (`responsive-viewing` "Phone width guarantees viewing only"); `openspec validate --specs --strict` passes after `openspec archive m6-ui-foundation --yes`.

Suggested fixture level: expanded - 11.1 edits a gate under `.git-hooks/` (Critical Path); 11.2 is documentation and the archive.
Minimal mergeable slice: 11.1 - the guard merges alone once no module remains; 11.2 closes the change after every other task.

## Spec coverage

| Capability           | Requirement                                                   | Tasks                                                                                |
| -------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `ui-foundation`      | Shared controls come from one vendored component set          | 2.2, 3.1, 4.1, 4.4, 4.5, 6.1, 6.6, 7.8, 8.1, 10.2, 10.3                              |
| `ui-foundation`      | Every operable control uses the shared layer                  | 2.2, 3.2, 4.1, 4.2, 4.3, 4.5, 5.1, 6.1, 6.4, 6.6, 7.2, 7.6, 7.8, 7.10, 8.1, 8.2, 9.2 |
| `ui-foundation`      | Semantic colour tokens serve both themes                      | 2.1, 7.2                                                                             |
| `ui-foundation`      | Vendored components pass every quality gate without exemption | 2.2, 3.1, 4.1, 4.4, 6.1, 6.6, 7.8, 8.1, 10.2, 10.3                                   |
| `ui-foundation`      | No CSS Module exists under src                                | 4.2, 5.1, 6.4, 6.6, 7.2, 7.5, 7.10, 8.1, 8.2, 11.1                                   |
| `theme`              | Every surface has a dark appearance                           | 9.2                                                                                  |
| `theme`              | The theme follows the system by default                       | 2.3, 9.1                                                                             |
| `theme`              | The session menu holds a three-state theme switch             | 9.1                                                                                  |
| `theme`              | The choice is remembered in the browser                       | 2.3, 9.1                                                                             |
| `theme`              | No page paints in the wrong theme first                       | 2.3, 9.1                                                                             |
| `theme`              | Pages without the session menu have no theme switch           | 9.1                                                                                  |
| `theme`              | An unknown stored choice follows the system                   | 2.3                                                                                  |
| `editor-chrome`      | The header holds its controls in a fixed order                | 6.4                                                                                  |
| `editor-chrome`      | A long map title stays on one line                            | 6.4                                                                                  |
| `editor-chrome`      | The AI status has a reserved place                            | 6.4                                                                                  |
| `editor-chrome`      | A generation that failed part-way offers 撤销并重试           | 6.5                                                                                  |
| `notices`            | The editor shows one levelled notice at a time                | 6.1                                                                                  |
| `notices`            | A notice carries at most one action                           | 6.1, 6.5                                                                             |
| `notices`            | The notice is an overlay that takes no layout space           | 6.1                                                                                  |
| `notices`            | A notice never disappears on a timer                          | 6.1                                                                                  |
| `notices`            | The notice is an alert with a dismiss control                 | 6.1                                                                                  |
| `page-states`        | Unknown routes show a localized not-found page                | 3.2                                                                                  |
| `page-states`        | Status pages share one layout                                 | 3.2, 5.1                                                                             |
| `page-states`        | Pending content uses one loading presentation                 | 3.1                                                                                  |
| `page-states`        | Each page sets its browser tab title                          | 3.3                                                                                  |
| `page-states`        | Signed-in visitor on a public form                            | 3.4                                                                                  |
| `responsive-viewing` | One breakpoint at 640 px separates the narrow layout          | 10.2                                                                                 |
| `responsive-viewing` | No page scrolls horizontally at 390 px                        | 10.1, 10.2                                                                           |
| `responsive-viewing` | The narrow editor header collapses into an overflow menu      | 10.2                                                                                 |
| `responsive-viewing` | Nothing is removed at phone width                             | 10.2, 10.3                                                                           |
| `responsive-viewing` | Chat and note are modal full-width drawers, one at a time     | 10.3                                                                                 |
| `responsive-viewing` | The note drawer opens only on request                         | 10.3                                                                                 |
| `responsive-viewing` | The canvas pans and zooms by touch                            | 10.3                                                                                 |
| `responsive-viewing` | Phone width guarantees viewing only                           | 10.1, 10.2, 10.3, 11.2                                                               |
| `canvas-editing`     | Collapse control on the node                                  | 7.3                                                                                  |
| `canvas-editing`     | Roots are emphasised                                          | 7.2                                                                                  |
| `canvas-editing`     | Edges are not keyboard focus stops                            | 7.4                                                                                  |
| `canvas-editing`     | Selection                                                     | 10.3                                                                                 |
| `canvas-editing`     | Context menu                                                  | 7.7, 7.8, 7.9                                                                        |
| `canvas-editing`     | Note panel                                                    | 7.10, 10.3                                                                           |
| `canvas-editing`     | Context menu pointer focus                                    | 7.8                                                                                  |
| `canvas-layout`      | Nodes have a maximum width and wrap their titles              | 7.1, 7.2                                                                             |
| `canvas-layout`      | Collapsed nodes hide their subtree                            | 7.3                                                                                  |
| `chat-panel`         | The 对话 button opens a docked chat panel                     | 8.2, 10.3                                                                            |
| `chat-panel`         | Chat notices use fixed texts                                  | 8.3                                                                                  |
| `chat-panel`         | The panel shows when AI is unavailable                        | 8.3                                                                                  |
| `text-import`        | The node menu imports pasted text under a node                | 8.1                                                                                  |
| `map-persistence`    | Editor header shows the save status                           | 6.2, 6.3                                                                             |
| `map-persistence`    | Leaving with unsaved changes asks for confirmation            | 6.3                                                                                  |
| `map-persistence`    | Save failures are visible                                     | 6.2, 6.3                                                                             |
| `map-library`        | Create a map                                                  | 5.2                                                                                  |
| `map-library`        | Readable list presentation                                    | 5.1                                                                                  |
| `provider-settings`  | Settings page                                                 | 4.3, 4.4                                                                             |
| `account-admin`      | Admin password reset                                          | 4.5                                                                                  |
| `naming-guard`       | CSS Modules under src are rejected                            | 11.1                                                                                 |
