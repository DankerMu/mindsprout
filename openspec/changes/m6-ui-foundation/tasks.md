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

**One surface, one styling system.** A task that restyles a surface removes that surface's CSS Module import in the same pull request, and deletes the module when no other file imports it. A module that several surfaces import is deleted by the task that removes its last import: `list-page.module.css` by 5.1, after 4.3 and 4.5 have moved the settings and admin page shells off it (design D4).

**Behaviour stays.** A control keeps its role and accessible name unless the task's spec delta changes it. An existing e2e spec that fails after a restyle is a regression, not a spec to rewrite; the only rewritten specs are the two context-menu specs (7.8) and the scenarios a delta of this change revises. One selector falls outside this rule because it addresses the notice by DOM structure, not by role and name: the notice probe of the two live acceptance specs, which 6.7 revises.

**New behaviour ships its e2e.** A task that adds a behaviour a user can see names its new Playwright mock scenarios in its verify (e2e) clause. Running an existing spec proves only that nothing regressed.

**Tests and docs.**

- TDD is required, and coverage is at least 90% per file. Every new `src/**` file ships its paired test.
- Each task lands the docs that its own work makes stale. Its verify clause names those doc lines.
- A task with a user-visible change adds one changeset.
- A task that adds a dependency carries the dependency justification line in its PR and passes `pnpm licenses:check` and `pnpm exec knip`.
- **Critical Paths.** 11.1 edits `.git-hooks/` and `constraints.yaml`, flags both edits in its PR and attaches `pnpm test:guardrails` evidence. No other task touches a Critical Path.
- **`AGENTS.md` edits.** 2.2 and 11.1 each propose one `AGENTS.md` edit. The owner accepts it before the merge, as `AGENTS.md` requires.

**Diff size.** Every task is planned to fit the 400-line limit. 7.8 is the one atomic replacement expected to exceed it; its PR carries `diff-limit-exempt` with the justification that the old menu view and its tests are deleted in the pull request that adds the new one.

**Verification tiers.**

| Tier       | What it is                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------------- |
| unit       | Vitest in node or jsdom; the per-file coverage gate.                                           |
| e2e        | `pnpm e2e` or `pnpm verify-ui "<title>"` (Playwright, own server and database, mock provider). |
| evidence   | A screenshot in `.run/ui-evidence/` of the task's surface in the light and the dark theme.     |
| guardrails | `pnpm test:guardrails`.                                                                        |

Every surface task verifies with unit, e2e and evidence, and reports zero console errors.

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. A task's verify clause covers every scenario of the requirements mapped to it; where a requirement has several tasks, each task covers the scenarios of its own part. 1.1 has no row: it is documentation. Three `ui-foundation` scenarios are review-only and say so: the recorded flavour, a raw colour in a component, and the absence of an exemption.

**Ordering.** Every edge below is a real dependency:

1. These have no prerequisites: 1.1.
2. Foundation: 2.1 needs 1.1. 2.2 and 2.3 need 2.1.
3. Page states: 3.1 and 3.2 need 2.2. 3.3 needs 3.2. 3.4 needs 1.1.
4. Account surfaces: 4.1 and 4.2 need 2.2. 4.3 needs 4.1. 4.4 needs 4.3. 4.5 needs 4.4.
5. Library: 5.1 needs 3.2, 4.3 and 4.5. 5.2 needs 5.1.
6. Editor chrome:
   - 6.1 and 6.2 need 1.1.
   - 6.4 needs 2.2.
   - 6.3 needs 6.1, 6.2 and 6.4.
   - 6.7 needs 2.2 and 6.1.
   - 6.5 needs 6.7.
   - 6.6 needs 4.1.
   - 6.8 needs 6.3.
7. Canvas:
   - 7.1, 7.4 and 7.7 need 1.1.
   - 7.2 needs 2.3 and 7.1.
   - 7.3, 7.5 and 7.6 need 7.2; 7.6 also needs 4.1.
   - 7.8 needs 2.2 and 7.2.
   - 7.9 needs 7.7 and 7.8.
   - 7.10 needs 6.6.
8. Chat and import: 8.1 needs 6.6. 8.2 needs 4.4. 8.3 needs 6.7 and 8.2.
9. Theme: 9.1 needs 3.2, 4.2, 4.5, 5.1, 6.4, 6.6, 6.7, 7.2, 7.5, 7.8, 7.10, 8.1 and 8.2. 9.2 needs 9.1.
10. Narrow screens: 10.1 needs 3.2, 4.1, 4.3, 4.5 and 5.1. 10.2 needs 6.3 and 9.1. 10.3 needs 7.10, 8.2 and 10.2. 10.4 needs 1.1.
11. Contract: 11.1 needs 4.2, 5.1, 6.4, 6.6, 7.2, 7.5, 7.10, 8.1 and 8.2. 11.2 needs every other task.

## 1. Decisions

- [x] 1.1 Add the proposed decision records (design D17).
  - Three records in `decisions/proposed/`, each with the next free number, following `.claude/skills/decision-record-lifecycle/SKILL.md` including the supersession search:
    - adopting Tailwind CSS + shadcn/ui: one flavour recorded in `components.json`, vendored files keep the generated names, vendored files get no gate exemption, and the cutover exception for two styling systems with its end (11.1);
    - full-site dark mode with the three-state switch;
    - replacing the hand-written components: what changes and what does not (design D6, D7).
  - The adoption record lists the rule edits that follow from it and the task that makes each: the "mixing CSS systems" note in `docs/engineering/typescript-rules.md` (2.1, removed by 11.1), TECH §7 (2.1, 2.2), the `AGENTS.md` Naming exception (2.2) and the CSS Module ban in `constraints.yaml` (11.1).
  - TECH §2 style row: Tailwind CSS + shadcn/ui, the flavour rule, a link to the adoption record.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; content evidence names the supersession-search result.

Suggested fixture level: none - decision records and one documentation row; the checks are the decisions and docs gates.
Minimal mergeable slice: atomic - one task; the three records cite each other and land together.

## 2. Foundation

- [x] 2.1 Install Tailwind CSS and add the global stylesheet with the tokens (design D1, D3).
  - `tailwindcss`, `@tailwindcss/postcss` and `postcss`; a PostCSS config; `src/app/globals.css` imported by the root layout.
  - Tokens as CSS variables for the light theme and for `.dark`: background, foreground, muted, border, ring, primary, destructive, info, warning, and the six node colours with a foreground each.
  - No surface is restyled. Unmigrated screens lose browser-default chrome through the base reset (design D4).
  - Docs, both made stale by this task:
    - `docs/engineering/typescript-rules.md`, the "mixing CSS systems" line: a note that the adoption record's cutover exception suspends it until 11.1, with a link to the record;
    - TECH §7's directory tree: `app/globals.css`.
  - Verify (unit): a test reads `globals.css` and finds a light and a dark value for every token of the list above, info and warning included.
  - Verify (e2e): the complete `pnpm e2e` passes unchanged; `pnpm build` passes; `pnpm dev` hot-reloads a stylesheet edit.
  - Verify: `pnpm licenses:check`, `pnpm exec knip` and `pnpm docs:check` pass; the PR names the two edited doc lines; evidence shows the library page with the token background in both themes.
- [x] 2.2 Initialise shadcn/ui and add the button with its first consumer (design D1, D2).
  - `components.json` with the CLI's default flavour; the class-merge helper beside the components; the vendored button trimmed to the variants used.
  - First consumer: every control of the canvas's top-right panel, which is 撤销, 重做 and 适应画布. Their names and disabled rules are unchanged.
  - Docs, both made stale by this task:
    - `AGENTS.md` Naming: vendored files under `src/components/ui/` keep the names the generator gives them, with a link to the adoption record;
    - TECH §7's directory tree: `components/ui/`.
  - Verify (unit, jsdom): every remaining button variant; disabled state; activation by Enter and Space.
  - Verify (e2e): `pnpm verify-ui "undo-redo"` and `pnpm verify-ui "fit to content"`.
  - Verify: `pnpm licenses:check`, `pnpm exec knip` and `pnpm docs:check` pass; the PR names the two edited doc lines.
- [x] 2.3 Add the theme provider (design D5).
  - `next-themes` with the class strategy, default `system`, system detection on; the root element tolerates the pre-hydration class. No switch yet.
  - An unknown stored value falls back to following the system.
  - Verify (unit, jsdom): system dark sets the dark class; a stored `dark` or `light` wins over the system; an unknown stored value follows the system.
  - Verify (e2e): with `prefers-color-scheme: dark` emulated the document has the dark class before first paint and the console has no hydration warning.

Suggested fixture level: expanded - 2.1 and 2.2 change project setup and add dependencies that every later task builds on; 2.3 adds state persisted in the browser.
Minimal mergeable slice: 2.1 - the stylesheet and tokens are green alone with the whole e2e suite unchanged; 2.2 and 2.3 are independent additions on top.

## 3. Page states

- [x] 3.1 Add the loading presentation and the route-level loading files (design D12).
  - One vendored loading component (spinner with text) used by the route-level loading files and by the in-page pending states that render bare text today (`正在打开…`, `正在加载导图…`, `正在读取用户列表`). The texts are unchanged.
  - Verify (unit, jsdom): the component's text and status role; each in-page pending state renders it.
  - Verify (e2e): `pnpm verify-ui "map-library"` and `pnpm verify-ui "map-editor"` pass.
- [x] 3.2 Add the status layout and the not-found page (design D12).
  - One status layout: a heading, one sentence and one action, with the rows of the design D12 table. The map status pages (找不到这张导图, 无法打开这张导图, 此导图由更新版本创建), the admin page's 无权访问 and the editor route's error file use it with the link 返回导图列表. `无法读取用户列表` stays as it is.
  - An app-level not-found page: 找不到页面, its sentence and the link. It is the same for every visitor and shows no session menu. A signed-out visit to an unknown route on a protected path still follows the `account-auth` redirect; a signed-out visit to `/native-auth/login/child` gets the page with status 404.
  - Verify (unit, jsdom): each of the five rows this task owns, with its heading, sentence and action.
  - Verify (e2e): new scenarios:
    - signed in, an unknown route shows the localized page and its link opens the library;
    - signed out, `/no-such-page` redirects to sign-in;
    - signed out, `/native-auth/login/child` answers 404 with the localized page and no session menu, and its link lands on `/login?next=%2F`;
    - an unknown map id shows the status layout.
  - Verify (e2e): `e2e/account-admin.spec.ts` passes unchanged; evidence in both themes.
- [x] 3.3 Set the browser tab titles (design D12).
  - `登录 · MindSprout`, `注册 · MindSprout`, `导图列表 · MindSprout`, `模型设置 · MindSprout`, `管理后台 · MindSprout`; the editor shows `<map title> · MindSprout` and follows every title change. `/` and `/admin` keep their title in every state; the not-found page and the editor route before a map is loaded show `MindSprout`.
  - Verify (unit, jsdom): the editor title after load, after a rename and after a generation that names the map.
  - Verify (e2e): new scenarios:
    - each page's title;
    - `/` keeps `导图列表 · MindSprout` while its list loads and while the list read fails;
    - `/admin` keeps `管理后台 · MindSprout` for a non-administrator, while its list loads and while the list read fails;
    - `MindSprout` on an unknown route when signed in, on `/native-auth/login/child` when signed out, on an unknown map id and on a map still loading;
    - the editor title after renaming the map from the library and reopening.
- [x] 3.4 Tell a signed-in visitor on the public forms that they are signed in (design D12).
  - `/login` and `/register` keep showing their form. With a valid session they also show `已登录为 <username>` and the link 进入导图库 above it. No redirect.
  - Verify (unit, jsdom): the line with and without a session, and after a failed session read.
  - Verify (e2e): signed in, both pages show the line and the link opens the library; signed out, neither shows it; `e2e/account-auth.spec.ts` passes unchanged.

Suggested fixture level: compact - isolated presentation components and page metadata; 3.4 reads the session through the existing session endpoint and changes no auth rule.
Minimal mergeable slice: 3.1 - the loading component replaces bare text and is green alone; 3.2 and 3.4 are independent of it and of each other; 3.3 follows 3.2, because only the app's own not-found page can carry the `MindSprout` title.

## 4. Account surfaces

- [x] 4.1 Restyle the sign-in and registration forms on the shared input, label and button.
  - Adds the vendored input and label. The forms keep their native form semantics and every `account-auth` behaviour (early input, pre-hydration submission, the links between the two forms).
  - Verify (unit, jsdom): the input and label variants; the form's existing tests pass unchanged.
  - Verify (e2e): `e2e/account-auth.spec.ts` and `e2e/account-auth-native.spec.ts` pass unchanged; evidence in both themes.
- [x] 4.2 Restyle the session menu.
  - Tailwind and tokens; `SessionMenu.module.css` is deleted. The username, the links and 退出登录 keep their names and behaviour.
  - Verify (e2e): `e2e/session.spec.ts` passes unchanged; evidence in both themes.
- [x] 4.3 Lay out the provider settings page: one field per row with field errors (design D14).
  - A label above each field. Base URL and 模型 are marked required always, API Key while the protocol is Anthropic native. A message raised before sending appears beside the field named in `provider-settings` "Settings page"; server and connection-test messages stay under the form. One field message shows at a time, in the existing order, and the next submit clears it. The messages are unchanged.
  - The settings page shell moves to the shared layer: `src/app/settings/page.tsx` stops importing `list-page.module.css` and its `<main>` is restyled with Tailwind and tokens.
  - Verify (unit, jsdom): every message at its place; the required marks for both protocols; two invalid fields show only the first message; the next submit clears it; the existing form tests pass.
  - Verify (e2e): new scenarios in `e2e/provider-settings.spec.ts`:
    - an empty Base URL shows its message beside Base URL and not under the form;
    - an empty Base URL with `abc` as context length shows only the Base URL message, and after a valid Base URL the context-length message beside its field;
    - API Key is marked required under `Anthropic 原生` and not under `OpenAI 兼容`;
    - a 400 answer still shows its message under the form.
  - Verify (e2e): `pnpm verify-ui "provider-settings"` passes; `src/app/settings/page.tsx` imports no CSS Module; evidence of the whole page in both themes.
- [x] 4.4 Confirm 清除配置 through the shared confirmation dialog and rewrite the Ollama hint (design D14).
  - Adds the vendored confirmation dialog with the behaviour of `ui-foundation` "The shared confirmation dialog behaves the same everywhere": modal, focus inside, 取消 and Escape cancel and return focus to the opener, a press outside keeps it open, the confirming button acts once.
  - 清除配置 opens it with the sentence of design D14 and the buttons 清除 and 取消; 取消 changes nothing; 清除 clears as today.
  - The hint reads `Ollama：填写部署服务器能访问到的地址（如 http://<主机>:11434/v1），Key 可留空；需要支持工具调用的模型`.
  - Verify (unit, jsdom): the dialog keeps focus inside it; 取消 and Escape close it and return focus to the opener; a press outside keeps it open; the confirming button acts once; clear after confirm; nothing sent after cancel; the hint text.
  - Verify (e2e): new scenarios in `e2e/provider-settings.spec.ts`:
    - 清除配置 then 取消 sends no request and keeps `当前使用：自定义模型`;
    - 清除配置 then Escape does the same and returns focus to 清除配置;
    - 清除配置 then 清除 sends one Clear request and shows `已清除，将使用平台默认模型`.
  - Verify (e2e): `pnpm verify-ui "provider-settings"` passes.
- [x] 4.5 Restyle the admin page and confirm the reset through the shared dialog (design D14).
  - The reset confirmation keeps its sentence, which names the account, has the buttons 重置 and 取消, and stops using the browser's `confirm`; 取消 sends nothing.
  - The user list and the admin page shell move to the shared layer: `src/app/admin/page.tsx` stops importing `list-page.module.css` and its `<main>` is restyled with Tailwind and tokens.
  - Verify (unit, jsdom): 重置, 取消 and Escape; the account name in the dialog; focus is on the row's 重置密码 control after a cancel.
  - Verify (e2e): `e2e/account-admin.spec.ts` passes with its confirmation step revised to the dialog, plus a new scenario: 取消 sends no reset request and returns focus to alice's 重置密码 control.
  - Verify (e2e): `src/app/admin/page.tsx` imports no CSS Module; evidence of the whole page in both themes.

Suggested fixture level: compact - presentation changes over unchanged account behaviour; no file under `src/contexts/account/` or `src/app/api/` changes, and the auth e2e specs pass unchanged.
Minimal mergeable slice: 4.1 - the two public forms restyle alone and bring the input and label; 4.2 is independent; 4.3, 4.4 and 4.5 follow in order.

## 5. Library

- [ ] 5.1 Restyle the library list, label the row time and give the list failure a retry (design D12, D14).
  - Rows show `更新于 <time>` and keep the machine-readable timestamp. A failed list read shows the status layout with 重试, which reads the list again.
  - `list-page.module.css` is deleted. The library page is its last importer: 4.3 and 4.5 moved the settings and admin page shells off it.
  - Verify (unit, jsdom): the row label; the failure state; a retry that succeeds; a retry that fails again shows the same page; a retry refused for an expired session follows the `account-auth` redirect.
  - Verify (e2e): `e2e/map-library.spec.ts`, `pnpm verify-ui "provider-settings"` and `e2e/account-admin.spec.ts` pass; `grep -r "list-page.module" src` prints nothing; evidence in both themes.
- [x] 5.2 Reuse the newest untouched map on 新建导图 (design D14).
  - The empty-map test is a pure function in `map/application`: title 新导图, the primary root has the default text, no children, no note and no colour, and the map has no floating roots. Chat history is not an input.
  - 新建导图 reads the listed maps titled 新导图, newest first and one at a time, and opens the first one that passes the test. It reads no map with another title and no map below the one it opens. When none passes, and as soon as a read fails, it creates a map as today.
  - Revise the e2e setups that need two 新导图 maps. Check `e2e/ai-live*.spec.ts` and `scripts/native-*` for a create-twice assumption; an edit under `scripts/native-*` carries the macOS arm64 evidence of `development-navigation` "Native-surface changes carry local macOS arm64 qualification".
  - Verify (unit): the pure test over an untouched map, a renamed one, one with a child, one with a floating root, one with an edited root text, one with a root note and one with a root colour.
  - Verify (unit, fake repository):
    - the newest untouched map is opened and nothing is written;
    - an untouched map below a touched 新导图 is opened after two reads;
    - maps with other titles are never read;
    - of two untouched maps only the newer is read;
    - when no map titled 新导图 is untouched, each is read once and a map is created;
    - a failed read stops the reads and creates a map;
    - a map with an untouched tree and stored chat turns is reused.
  - Verify (e2e): two activations of 新建导图 with no edit in between leave one 新导图 in the library; new scenario: with an untouched 新导图 listed below a newer 新导图 that has a child, 新建导图 opens the untouched one and the library still lists two maps; `e2e/map-library.spec.ts` passes.

Suggested fixture level: compact - a list restyle and one client-side rule over the existing repository port; no stored shape changes.
Minimal mergeable slice: 5.1 - the restyle merges alone; 5.2 adds the reuse rule on the same component.

## 6. Editor chrome

- [x] 6.1 Give the store's notice a level and an optional action (design D11).
  - The store's notice gains a level set where it is raised: failures `error`, session expiry and `主根不能删除` `warning`, `精简完成：没有可精简的内容` `info`. The save-failure notice still exists until 6.3 removes it; here it is `error`.
  - A notice may carry one action as data. The session-expiry notice carries 重新登录; no other notice carries one yet.
  - No view changes. The in-flow notice and the separate 重新登录 link render as they do today, from the new shape.
  - Verify (unit): every raise site sets the level of design D11: the Generate, Grow, Import and Chat notices, the stored-chat notices, the session-expiry notice, the save-failure notice and `主根不能删除`. Only the session-expiry notice carries an action.
  - Verify (unit, jsdom): the existing notice and editor view tests pass with only the notice shape touched.
  - Verify (e2e): `e2e/node-grow.spec.ts` and `e2e/topic-generation.spec.ts` pass unchanged.
- [x] 6.2 Expose the save state in the editor store (design D10).
  - `saved`, `saving` (the editor's map differs from the last stored one and no failure is current: a waiting edit, a write in flight, an open undo group, an AI session) and `failed`; a retry action that writes the pending map now.
  - Nothing a user sees changes. The save-failure notice keeps being raised: it is the only failure signal until 6.3 shows the status. A save refused for an expired session is `failed` and the session-expiry notice still shows.
  - Verify (unit, fake repository): every transition, including a failure followed by a newer successful save, a retry that fails again, and the rule of `map-persistence` "Save failures are visible" for which save clears a failure; a failed write still raises the save-failure notice.
- [x] 6.3 Show the save status with 重试 in the header (design D10).
  - 已保存, 保存中… or 保存失败 with 重试, in the save-status place 6.4 reserved.
  - This pull request also stops raising the save-failure notice, so a failed save always has exactly one visible signal. A save refused for an expired session shows 保存失败 with 重试 beside the session-expiry notice.
  - Verify (unit, fake repository): a failed write raises no notice; a write refused for an expired session still raises the session-expiry notice.
  - Verify (unit, jsdom): each status; 重试 calls the action; the whole header order of `editor-chrome` "The header holds its controls in a fixed order", with the status between the title and the AI status.
  - Verify (e2e): new scenarios in `e2e/map-editor.spec.ts`, which has no save-failure assertion today. They fail the map writes with `page.route`:
    - an edit shows 保存中… and then 已保存;
    - with writes failing the header shows 保存失败 with 重试 and no notice appears;
    - 重试 recovers once writes succeed, without another edit;
    - a write answered 401 shows 保存失败 with 重试 beside the session-expiry notice.
  - Verify (e2e): evidence of the three statuses in both themes.
- [x] 6.4 Lay out the editor header (design D9).
  - Order: back link, title, the save-status place, AI status, the header slot, 对话, session menu. The save-status place is reserved and empty until 6.3 fills it. The title is one line with an ellipsis and its full text as accessible name.
  - The AI status slot has a reserved width, shows `AI 正在生成…` with the existing 停止生成 control while any AI session runs, and is empty otherwise.
  - `EditorView.module.css` is deleted.
  - Verify (unit, jsdom): the order, with the save-status place between the title and the AI status; the slot's content for each session kind and when idle; the title's accessible name is the full title.
  - Verify (e2e): the header's other controls keep their position when a generation starts and ends; a 200-character title stays on one line; evidence in both themes.
- [x] 6.5 Offer 撤销并重试 after a generation fails past its first op (design D9).
  - A `生成中断：` notice carries the action. It undoes that generation's step, restores the map title the generation replaced, fills the topic form with the failed topic, dismisses the notice and sends nothing.
  - The action is on the notice only while that generation's step is the newest undo step and not undone. It leaves the notice, for good, when another undo step is added, when the step is undone by Cmd/Ctrl+Z or the 撤销 control, or when an AI session starts. A redo does not bring it back.
  - `生成失败：` notices, a rolled-back generation, and Grow, Import and Chat failures carry no action.
  - Verify (unit, fake `AiSource`):
    - the action is present only on a `生成中断：` notice; a rolled-back generation has none;
    - it restores the empty map and the earlier title, fills the topic, removes the notice and sends nothing;
    - a title the generation did not replace stays;
    - a new undo step and a manual undo each remove the action and leave the notice; a started session removes the action, and its start clears this AI-raised notice as `notices` lets the raising capability do;
    - a redo after a manual undo restores the tree and does not bring the action back;
    - a redo after 撤销并重试 restores the tree and keeps the restored title.
  - Verify (e2e): new scenarios: a mock mid-stream failure, then 撤销并重试, then 生成 succeeds; a mock mid-stream failure, then Cmd/Ctrl+Z, after which the notice is still shown without 撤销并重试.
- [x] 6.6 Restyle the topic form on the shared input, text area and button.
  - Adds the vendored text area. `TopicForm.module.css` is deleted. Both modes keep their rules.
  - Verify (unit, jsdom): the text area; the form's existing tests pass unchanged.
  - Verify (e2e): `e2e/topic-generation.spec.ts` and `e2e/text-import.spec.ts` pass unchanged; evidence in both themes.
- [x] 6.7 Render the notice as an overlay (design D11).
  - Adds the vendored alert. The overlay is fixed at the top of the editor, takes no layout space, exposes the level as `data-level`, takes its colours from the level's token (`error` destructive, `warning` warning, `info` info), keeps `role="alert"` and the 关闭提示 control, and has no timer.
  - It renders the notice's action, so the 重新登录 link moves into the notice. The in-flow notice component is deleted.
  - Revise the notice probe inside `timed()` in `e2e/ai-live.spec.ts` and `e2e/ai-live-user-provider.spec.ts`; a notice still fails the run at once.
    - Today the probe is the raw-DOM selector `[role="alert"] > button[aria-label="关闭提示"]`. It needs a direct-child button and an `aria-label` attribute; `notices` pins neither.
    - The revised probe matches what the same specs' `notice(page)` locator matches: an element with `role="alert"` that holds, at any depth, a control whose accessible name is 关闭提示. It requires neither a direct-child button nor an `aria-label` attribute; the mock scenario below decides whether it matches the rendered overlay.
    - The probe has one definition under `e2e/support/`. Both live specs and the mock scenario below import it, so the scenario proves the expression the live runs use. Nothing else in the two live specs' walk changes.
  - Verify (unit, jsdom): the vendored alert's variants; each level's `data-level` and token class; the action; dismissal; replacement by a newer notice; clearing by the capability that raised it; no disappearance after a long fake-timer advance.
  - Verify (e2e): new scenarios:
    - the canvas and its nodes keep their position when a notice appears and when it is dismissed;
    - Delete with the primary root selected shows `主根不能删除` with `data-level="warning"`;
    - a failed generation shows `data-level="error"`, and a 精简 without ops shows `data-level="info"`;
    - each level's computed colours are its token's values in the light and in the dark theme;
    - the live specs' notice probe, imported from `e2e/support/` and evaluated in the page, matches the overlay at each of the three levels, and matches nothing before a notice is shown and after 关闭提示. This runs in the default mock `pnpm e2e`, so it needs no paid key.
  - Verify (e2e): `e2e/node-grow.spec.ts`, `e2e/topic-generation.spec.ts` and the session-expiry scenarios of `e2e/m2-acceptance.spec.ts` pass unchanged; evidence of the three levels in both themes.
  - Verify (live specs, keyless, local): CI never collects `e2e/ai-live.spec.ts` and `e2e/ai-live-user-provider.spec.ts` (decision 0039), so the PR records one rehearsal of each: `AI_PROVIDER=mock pnpm e2e:live`, and `AI_PROVIDER=mock pnpm e2e:live:user` with any values for the three `E2E_LIVE_USER_*` variables (`ai-live-acceptance` "Keyless platform rehearsal" and "Rehearsal"). The rehearsals prove that the two revised files still run; their walk raises no notice, so the probe's proof is the mock scenario above.
- [x] 6.8 Confirm leaving with unsaved changes (design D10).
  - While the save state is `saving` or `failed` the page registers the browser's leave confirmation (`beforeunload`); in `saved` it registers none. The flush on page hide and on unmount stays. 返回导图列表 unloads nothing and asks nothing.
  - README Known Limitations: the immediate-reload sentence names the leave confirmation; the limitation stays disclosed, as `map-library` "Published canvas limitations" requires.
  - Existing e2e specs unload an editor document in three ways, and each way triggers the confirmation:
    - `reload()`: `canvas-editing`, `chat-panel`, `context-menu`, `inline-title`, `m1-acceptance`, `m2-acceptance`, `node-creation`, `text-import`, `topic-generation` and `undo-redo`;
    - `goBack()`: `text-import` and `topic-generation`;
    - a second `page.goto()`: `canvas-editing`, `chat-panel`, `m2-acceptance`, `node-grow` and `map-editor`.
  - Each such unload that follows an edit waits for 已保存 first, or accepts the confirmation through a Playwright `dialog` handler where the scenario needs the immediate unload. Nothing else in those specs changes.
  - Verify (unit, jsdom): the leave handler is registered only in the two unsaved states and removed in `saved`; 返回导图列表 after a failed save registers no confirmation and flushes on unmount.
  - Verify (e2e): new scenarios that listen for the Playwright `dialog` event of type `beforeunload`:
    - a reload during the save delay raises it; dismissing it keeps the editor with the rename, which is then saved; accepting it reloads;
    - a reload after a failed save raises it;
    - a reload while the status is 已保存 raises none;
    - 返回导图列表 right after an edit raises none, and the edit is saved;
    - 返回导图列表 after a failed save raises none.
  - Verify (e2e): the complete `pnpm e2e` passes, the specs listed above included; the PR names the edited README line.

Suggested fixture level: expanded - 6.1 and 6.2 change shared editor state that autosave and every AI session touch, and 6.3 and 6.8 change what the user is told about unsaved data.
Minimal mergeable slice: 6.1 - the notice level is store-only and green with the view unchanged; 6.2 is store-only too and keeps the save-failure notice; 6.4, 6.6 and 6.7 are independent surfaces, 6.7 after 6.1; 6.3 joins 6.2 and 6.4, comes after 6.1 because both edit the save-failure notice's raise site, and removes that notice in the pull request that shows the status; 6.8 follows 6.3; 6.5 follows 6.7.

## 7. Canvas

- [x] 7.1 Add the node width limit to the layout inputs (design D8).
  - The 280 px constant lives with the layout code. The size estimate for an unmeasured node wraps at that width.
  - Verify (unit): the estimate for a short title, a title that wraps to two and to five lines, and one unbroken long word; `layoutForest` with wrapped sizes keeps same-depth boxes apart; the determinism test passes.
- [x] 7.2 Restyle the node: tokens, wrapping, root emphasis, class-based theme (design D3, D4, D8).
  - A node is at most 280 px wide, wraps its title and breaks an overlong word. Roots render heavier. The six colours come from the tokens and follow the theme class. The canvas passes the resolved theme to React Flow.
  - `MindNodeView.module.css` has two importers besides the node view, and this task moves both off it:
    - the old context menu (`ContextMenu.tsx`) takes its swatch classes from the module; the swatches move to the token classes the node uses. The menu view is otherwise untouched until 7.8;
    - `MindNodeView.test.tsx` asserts the module's class names; it asserts the token classes instead.
  - `MindNodeView.module.css` is deleted once nothing imports it.
  - The rubber-band selection rectangle takes its border and fill from a token (the fill at reduced opacity) instead of the two raw colour values set inline in the canvas; it has no other change.
  - Verify (unit, jsdom): the class set for each colour, for a root and for a non-root; the old menu's tests pass with the swatches on the token classes; the rubber-band rectangle carries the token class and no inline colour.
  - Verify (e2e): a 120-character title is at most 280 px wide with its note indicator inside the box, and its column does not widen past it; a node gains the emphasis when detached and loses it on undo; the swatch-matches-node scenario of `canvas-editing` passes in both themes; `e2e/context-menu.spec.ts` and `e2e/large-map.spec.ts` pass unchanged; `grep -r "MindNodeView.module" src` prints nothing; evidence in both themes.
- [x] 7.3 Make the collapse badge a toggle control (design D8).
  - Outside the node's title button and its 280 px box; pointer-only, not a Tab stop; does not change the selection. Collapsed: the hidden count, expands on activation. Expanded with children: a collapse mark while the node is selected or hovered, collapses on activation. One `update_node`, one undo step, inert while tree editing is locked or a title is being edited.
  - The e2e assertion that a click on the collapsed indicator does nothing is reversed, as `canvas-layout` "Collapsed nodes hide their subtree" now states.
  - Verify (unit, jsdom): both states; activation dispatches once; inert during a session and during a title edit; no button nested in a button; not a Tab stop; outside the node box; the selection is unchanged.
  - Verify (e2e): click to collapse and to expand; one undo restores; no node moves when the collapse mark appears.
- [x] 7.4 Take edges out of the keyboard focus order (design D8).
  - Verify (e2e): from the canvas, Tab never lands on an edge; the red run on `main` shows it does.
- [x] 7.5 Move the canvas motion styles to the shared layer.
  - The layout transition and the new-node fade keep their behaviour (`canvas-layout` "Layout changes animate and new nodes fade in"). `canvas-motion.module.css` is deleted.
  - The module has one importer besides `node-drag.tsx`: `src/components/canvas/node-drag.test.tsx` asserts the module's `motion` class on the React Flow root. It stops importing the module and asserts the shared-layer class that `node-drag.tsx` sets there instead.
  - Verify (unit, jsdom): the React Flow root carries the class while no drag gesture is live and loses it for a live gesture; it has the class again after a drop, after a release that does not drop and after a cancelled gesture; `node-drag.tsx` keeps its per-file coverage.
  - Verify (e2e): `e2e/canvas-motion.spec.ts` and `e2e/single-node-drag.spec.ts` pass unchanged; `grep -r "canvas-motion.module" src` prints nothing.
- [x] 7.6 Give the inline title editor the shared input's styling (design D7).
  - Behaviour is unchanged.
  - Verify (e2e): `e2e/inline-title.spec.ts` passes unchanged; evidence in both themes.
- [x] 7.7 Add the disabled reason to the menu registry (design D6).
  - An item may state why it is disabled. The reasons are the ones listed in `canvas-editing` "Context menu"; an item disabled only because an AI session runs has none, since the menu does not open then.
  - Verify (unit): every listed case returns its reason, in the stated priority for the AI items; an enabled item and the session-only case return none; during a session the registry reports 导入文本… as disabled (`text-import` "The registry disables the item during a session").
- [x] 7.8 Rebuild the context menu view on the shared menu component (design D6).
  - Atomic replacement: the old view and its tests are deleted in this pull request. The registry is unchanged.
  - The menu opens at the pointer for the node React Flow reports. Submenus open as their own popup and are marked with an arrow. The pinned keyboard and focus behaviour is the list in design D6; what D6 leaves to the component is asserted as the component does it.
  - Placement: in a viewport of at least 640 × 480 px a submenu opens beside its parent item and the menu and its submenus lie fully inside the viewport. In a smaller viewport the menu and an open submenu each stay inside the viewport and scroll within themselves, and a submenu may cover part of its parent menu.
  - `e2e/context-menu.spec.ts` and `e2e/context-menu-focus.spec.ts` are rewritten first and fail against the old view where the behaviour changes.
  - Verify (unit, jsdom): the vendored menu's variants and keyboard; the ten items in order for a tree node, the primary root and a floating root; the colour swatches and names.
  - Verify (e2e): the two rewritten specs. They include the placement scenarios at 640 × 480 px (menu near the bottom-right corner, submenu beside its parent, all inside) and at 390 × 844 px (menu and colour submenu inside the viewport, every item reachable, 蓝 can be chosen), and the scenario that a right-click during an AI session opens no menu.
  - Verify (e2e): `e2e/node-grow.spec.ts` and `e2e/text-import.spec.ts` pass with only their menu-opening steps touched; evidence of the open menu and a submenu in both themes.
- [x] 7.9 Show the reason on disabled menu items (design D6).
  - The reason is visible secondary text on the item and its accessible description; it is not part of the item's accessible name.
  - Verify (unit, jsdom): each disabled item shows its reason and exposes it as its description; the accessible name is unchanged.
  - Verify (e2e): the primary root's 删除 and a multi-selection's AI 生长 show their reasons.
- [x] 7.10 Rebuild the note panel on the shared label and text area (design D7).
  - Docked and non-modal at desktop width. Commit-on-blur and the note indicator are unchanged. `NotePanel.module.css` is deleted.
  - Verify (unit, jsdom): the panel's existing tests pass unchanged.
  - Verify (e2e): the note scenarios of `e2e/context-menu.spec.ts`, `e2e/context-menu-focus.spec.ts`, `e2e/collapse-control.spec.ts` and `e2e/m1-acceptance.spec.ts` pass unchanged; evidence in both themes.

Suggested fixture level: expanded - 7.2 changes the size every layout is computed from, and 7.8 replaces a shared entry point whose focus handling regressed before (`menu-pointer-focus`).
Minimal mergeable slice: 7.1 - the constant and the estimate are pure and green alone; 7.4 and 7.7 are independent leaves; 7.2 follows 7.1; 7.3, 7.5 and 7.6 follow 7.2; 7.8 is atomic by itself; 7.9 follows 7.7 and 7.8; 7.10 is independent of the menu.

## 8. Chat and import

- [x] 8.1 Rebuild the import dialog on the shared dialog (design D7).
  - Adds the vendored dialog. Modal, titled `导入到「<target title>」`. Escape and 取消 close it; a press outside does not. Focus returns to the canvas on every close. `ImportDialog.module.css` is deleted.
  - Verify (unit, jsdom): the dialog's focus trap and Escape; the title for a target, for an empty title (`导入到「未命名节点」`) and for a long title (truncated, whole accessible name); no close control besides 取消; an outside press keeps the dialog and its text; the existing focus tests pass.
  - Verify (e2e): `e2e/text-import.spec.ts` passes with the dialog locator revised; evidence in both themes.
- [x] 8.2 Give the chat panel a header and the shared confirmation (design D7, D14).
  - A header with the title 对话 and a close button named 关闭对话 that closes the panel as the 对话 toggle does and moves focus to the canvas.
  - 清空对话 opens the shared confirmation dialog with its existing sentence and the buttons 清空 and 取消. 取消 and Escape send nothing and return focus to 清空对话. The inline confirmation region is removed (`chat-panel` "清空对话 clears the map's history after confirmation").
  - `ChatPanel.module.css` is deleted.
  - Verify (unit, jsdom): close from the header during and outside a session, with focus on the canvas afterwards; 清空, 取消 and Escape of clearing, with focus on 清空对话 after the last two; the existing panel tests pass.
  - Verify (e2e): new scenarios in `e2e/chat-panel.spec.ts`:
    - the panel header shows 对话 and 关闭对话; 关闭对话 closes the panel, leaves focus on the canvas, and 对话 opens it again;
    - during a chat session 关闭对话 closes the panel, the session keeps running and the header Stop control stays visible;
    - 清空对话 opens the shared dialog and sends nothing; 取消 and Escape close it, send nothing and return focus to 清空对话; a press outside keeps it open; 清空 clears the list.
  - Verify (e2e): the spec's existing clearing scenarios pass with their confirmation step revised to the dialog; evidence in both themes.
- [x] 8.3 Show chat failures inside the open panel (design D7).
  - Where a failure shows is fixed when it happens: above the input with the panel open, an editor notice with it closed. The texts are unchanged. The in-panel failure is built on the vendored alert, has a 关闭提示 control and is cleared by the next sent message. Session expiry stays an editor notice; `ai-unavailable` with the panel open shows only the unavailable state.
  - Verify (unit, fake `AiSource`): each failure code with the panel open and closed; dismissal; replacement by a newer chat failure; clearing on the next send; persistence across closing and reopening; the two exceptions.
  - Verify (e2e): a mock chat failure with the panel open shows in the panel and raises no editor notice.

Suggested fixture level: compact - presentation changes over unchanged session rules; the import and chat e2e specs keep their behaviour assertions.
Minimal mergeable slice: 8.1 - the import dialog is independent of the chat panel and green alone; 8.2 and then 8.3 follow on the chat panel.

## 9. Theme

- [x] 9.1 Add the three-state theme switch to the session menu (design D5).
  - 浅色 / 深色 / 跟随系统, with the current choice marked. The choice applies at once on every page and survives a reload and a sign-out. A page without the session menu has no switch.
  - Verify (unit, jsdom): each choice sets the class and the stored value and is marked; 跟随系统 follows a system change while the page is open.
  - Verify (e2e): new scenarios:
    - the session menu of the library, the editor, the settings page and the admin page each offers the three states;
    - choose 深色 with the system in light, reload: the page is dark before first paint, 深色 is the one marked state, and the canvas and an open menu are dark;
    - with 深色 stored on a light system, `/login`, `/no-such-page` and `/maps/does-not-exist` are dark and show no switch;
    - with no stored choice under an emulated dark system, `/register` is dark and shows no switch;
    - a fresh browser context follows the system.
- [x] 9.2 Add the theme walk.
  - One e2e spec that visits every page and the editor's panels, menu and dialogs in both themes and asserts the page background and foreground come from the tokens.
  - Verify (e2e): the spec passes; its screenshots are the change's dark-mode evidence.

Suggested fixture level: compact - a browser-local preference over the provider added in 2.3; no server state.
Minimal mergeable slice: 9.1 - the switch is green alone once every surface uses the tokens; 9.2 is a test-only task after it.

## 10. Narrow screens

- [ ] 10.1 Make the pages fit a 390 px viewport (design D13).
  - Sign-in, registration, library, settings, admin, the not-found page and the status pages do not scroll horizontally at 390 px. The editor is 10.2's.
  - Verify (e2e): one new spec at a 390 px viewport asserts no horizontal overflow on each of those pages, the status pages being an unknown route, an unknown map, an unreadable map, `/admin` as a non-administrator and a library whose list cannot be read; evidence.
- [x] 10.2 Collapse the editor header below 640 px (design D13).
  - The back link, the truncated title, the save status and one overflow menu holding every other header control: 对话 and the session menu's entries, which are 模型设置, the theme switch, 退出登录 and, for the administrator, 管理后台. 停止生成 stays in the header row while an AI session runs. Adds the vendored dropdown menu if the header is its first consumer.
  - 备注 joins the overflow menu in 10.3, which completes `responsive-viewing` "Overflow menu contents".
  - Verify (unit, jsdom): the overflow menu lists every moved control and each works, the theme switch included; 停止生成 is outside the menu during a session.
  - Verify (e2e): new scenarios:
    - at 390 px the header is one row, shows no 对话 button and no session menu, and the page does not scroll horizontally;
    - the overflow menu offers 对话, 模型设置, the three theme states and 退出登录, and 管理后台 to the administrator;
    - choosing 深色 in the overflow menu turns the editor dark and marks 深色;
    - 对话 in the overflow menu opens the chat panel;
    - a running generation, Grow, import and chat can each be stopped from the header row, and 停止生成 is gone once the session ends;
    - at 639 px the header is the narrow one; at 640 px and at 768 px it is the desktop one.
  - Verify (e2e): evidence.
- [x] 10.3 Open chat and note as full-width drawers below 640 px (design D7, D13).
  - Adds the vendored drawer. At 640 px and above both panels stay docked. Below it each is a full-width drawer over the canvas area that leaves the header row and part of the canvas visible.
  - Modal over the canvas area only: the canvas outside the drawer is inert and out of the focus order, while the header row (the back link, the save status with 重试, the overflow menu, 停止生成) and the editor notice stay operable. The task's first tests are red on these points.
  - Closing: the close control (关闭对话, 关闭备注), Escape pressed inside the drawer, a press on the canvas area outside it, which does nothing else, and opening the other drawer from the overflow menu. After the first three, focus is on the canvas. 对话 chosen with the chat drawer open closes it; 备注 chosen with the note drawer open leaves it open.
  - This task adds 备注 to the overflow menu, enabled with exactly one node selected. The note drawer opens from it and from 编辑备注 with focus in the note field, never by selecting a node; closing keeps the selection.
  - Closing the note drawer by any path commits typed text as one undo step; an unchanged note commits nothing; when a running session removes the drawer's node, the drawer closes and commits nothing.
  - Verify (unit, jsdom):
    - the vendored drawer's parts; focus enters the drawer and Tab never reaches the canvas;
    - each close path and the focus after it; opening one drawer closes the other; the open drawer's own entry;
    - 备注 is disabled with no node or several nodes selected;
    - the note commit on each close path; no commit for an unchanged note; the close when the drawer's node is removed.
  - Verify (e2e): new scenarios at 390 px:
    - each drawer is 390 px wide with the header row and part of the canvas visible, and the canvas keeps its width;
    - the overflow menu offers 备注 beside the entries of 10.2, and opens while a drawer is open;
    - the notice's 关闭提示 works above an open drawer and leaves the drawer open;
    - each drawer closes by its close control, by Escape and by a press outside, which selects nothing, with focus on the canvas afterwards;
    - 对话 in the overflow menu replaces the note drawer, and 备注 replaces the chat drawer;
    - with the note drawer open during a Grow session, and with the chat drawer open during an import and during a chat session, 停止生成 in the header row stops the session and the drawer stays open;
    - the note drawer opens from 备注 and from 编辑备注, and closing it keeps the selection;
    - a note typed in the drawer is committed as one undo step on each close path;
    - selecting a node opens no drawer.
  - Verify (e2e): at 768 px and at 1280 px both panels stay docked and `e2e/chat-panel.spec.ts` passes unchanged; evidence.
- [x] 10.4 Pan and zoom the canvas by touch below 640 px (design D13).
  - A one-finger drag on blank canvas pans and a pinch zooms, within the existing zoom limits. A touch drag never rubber-band selects. Mouse behaviour is unchanged at every width.
  - Verify (unit, jsdom): the canvas's pan and selection configuration below and above the breakpoint.
  - Verify (e2e): new scenarios at 390 px with touch input:
    - a 100 px one-finger drag on blank canvas shifts the viewport by 100 px, moves no node and changes no selection;
    - a pinch outward and then inward zooms in and then out;
    - a one-finger drag across three nodes selects none.
  - Verify (e2e): the mouse rubber-band scenario of `canvas-editing` and the space-drag scenario of `e2e/map-editor.spec.ts` pass unchanged.

Suggested fixture level: compact - layout rules behind one breakpoint; desktop behaviour is pinned by the unchanged specs.
Minimal mergeable slice: 10.1 - the page fixes touch no editor file and are green alone; 10.4 is independent of every other task of the group; 10.2 follows the theme switch (9.1); 10.3 follows 10.2, whose overflow menu it extends.

## 11. Contract and documentation

- [ ] 11.1 Reject CSS Modules under `src/` (design D4, D17).
  - The naming guard fails on any `*.module.css` under `src/`. The rule is declared in `constraints.yaml` under `code_canonicality`, and `.git-hooks/check-naming.sh` reads it from there with a built-in fallback, as it does for its other patterns. This task lands only after the last module is deleted.
  - Docs, all made stale by this task:
    - `AGENTS.md` "Code Canonicality → Enforcement": a row for the CSS Module ban;
    - the enforcement index row for the naming guard;
    - `docs/engineering/typescript-rules.md`: the cutover note of 2.1 is removed, so "mixing CSS systems" is in force again;
    - the `naming-guard` spec's Purpose line names the third class of rejection at archive (11.2).
  - The PR flags the `.git-hooks/` and `constraints.yaml` edits.
  - Verify (guardrails): `pnpm test:guardrails` with cases that a staged `src/x.module.css` is rejected, that writing one is rejected at write time, that a stylesheet outside `src/` and `src/app/globals.css` are accepted, and that the guard takes the rule from `constraints.yaml`; `find src -name '*.module.css'` prints nothing.
  - Verify: `pnpm docs:check` and `pnpm anti-drift` pass; the PR names the edited lines of `constraints.yaml`, `AGENTS.md`, the enforcement index and `typescript-rules.md`.
- [ ] 11.2 Implement the decision records, close the docs and archive the change.
  - Move the three records to `decisions/implemented/`. README Known Limitations: remove the items this change fixes; add that editing is not supported at phone width. TECH §2 states the final flavour.
  - Edit the Purpose lines a delta cannot change: `chat-panel` (the panel is a drawer below 640 px) and `naming-guard` (CSS Modules under `src/`).
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; README states that editing is not supported at phone width (`responsive-viewing` "Phone width guarantees viewing only"); `openspec validate --specs --strict` passes after `openspec archive m6-ui-foundation --yes`; a grep for hex, `rgb(` and `hsl(` colour literals in non-test `.ts` and `.tsx` files under `src/` prints nothing, the one concrete check behind `ui-foundation` "Raw colour in a component".

Suggested fixture level: expanded - 11.1 edits two gates, `.git-hooks/` and `constraints.yaml` (Critical Paths); 11.2 is documentation and the archive.
Minimal mergeable slice: 11.1 - the guard merges alone once no module remains; 11.2 closes the change after every other task.

## Spec coverage

| Capability           | Requirement                                                   | Tasks                                                                                     |
| -------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `ui-foundation`      | Shared controls come from one vendored component set          | 2.2, 3.1, 4.1, 4.4, 4.5, 6.6, 6.7, 7.8, 8.1, 8.2, 10.2, 10.3                              |
| `ui-foundation`      | The shared confirmation dialog behaves the same everywhere    | 4.4, 4.5, 8.2                                                                             |
| `ui-foundation`      | Every operable control uses the shared layer                  | 2.2, 3.2, 4.1, 4.2, 4.3, 4.5, 5.1, 6.3, 6.4, 6.6, 6.7, 7.2, 7.6, 7.8, 7.10, 8.1, 8.2, 9.2 |
| `ui-foundation`      | Semantic colour tokens serve both themes                      | 2.1, 7.2                                                                                  |
| `ui-foundation`      | Vendored components pass every quality gate without exemption | 2.2, 3.1, 4.1, 4.4, 6.6, 6.7, 7.8, 8.1, 10.2, 10.3                                        |
| `ui-foundation`      | No CSS Module exists under src                                | 4.2, 5.1, 6.4, 6.6, 7.2, 7.5, 7.10, 8.1, 8.2, 11.1                                        |
| `theme`              | Every surface has a dark appearance                           | 9.2                                                                                       |
| `theme`              | The theme follows the system by default                       | 2.3, 9.1                                                                                  |
| `theme`              | The session menu holds a three-state theme switch             | 9.1, 10.2                                                                                 |
| `theme`              | The choice is remembered in the browser                       | 2.3, 9.1                                                                                  |
| `theme`              | No page paints in the wrong theme first                       | 2.3, 9.1                                                                                  |
| `theme`              | Pages without the session menu have no theme switch           | 9.1                                                                                       |
| `theme`              | An unknown stored choice follows the system                   | 2.3                                                                                       |
| `editor-chrome`      | The header holds its controls in a fixed order                | 6.3, 6.4                                                                                  |
| `editor-chrome`      | A long map title stays on one line                            | 6.4                                                                                       |
| `editor-chrome`      | The AI status has a reserved place                            | 6.4                                                                                       |
| `editor-chrome`      | A generation that failed part-way offers 撤销并重试           | 6.5                                                                                       |
| `notices`            | The editor shows one levelled notice at a time                | 6.1, 6.7                                                                                  |
| `notices`            | A notice carries at most one action                           | 6.1, 6.5, 6.7                                                                             |
| `notices`            | The notice is an overlay that takes no layout space           | 6.7                                                                                       |
| `notices`            | A notice never disappears on a timer                          | 6.7                                                                                       |
| `notices`            | The notice is an alert with a dismiss control                 | 6.7                                                                                       |
| `page-states`        | Unknown routes show a localized not-found page                | 3.2                                                                                       |
| `page-states`        | Status pages share one layout                                 | 3.2, 5.1                                                                                  |
| `page-states`        | Pending content uses one loading presentation                 | 3.1                                                                                       |
| `page-states`        | Each page sets its browser tab title                          | 3.3                                                                                       |
| `page-states`        | Signed-in visitor on a public form                            | 3.4                                                                                       |
| `responsive-viewing` | One breakpoint at 640 px separates the narrow layout          | 10.2, 10.3                                                                                |
| `responsive-viewing` | No page scrolls horizontally at 390 px                        | 10.1, 10.2                                                                                |
| `responsive-viewing` | The narrow editor header collapses into an overflow menu      | 10.2, 10.3                                                                                |
| `responsive-viewing` | Nothing is removed at phone width                             | 10.2, 10.3                                                                                |
| `responsive-viewing` | Chat and note are modal full-width drawers, one at a time     | 10.3                                                                                      |
| `responsive-viewing` | The note drawer opens only on request                         | 10.3                                                                                      |
| `responsive-viewing` | The canvas pans and zooms by touch                            | 10.4                                                                                      |
| `responsive-viewing` | Phone width guarantees viewing only                           | 10.2, 10.4, 11.2                                                                          |
| `canvas-editing`     | Collapse control on the node                                  | 7.3                                                                                       |
| `canvas-editing`     | Roots are emphasised                                          | 7.2                                                                                       |
| `canvas-editing`     | Edges are not keyboard focus stops                            | 7.4                                                                                       |
| `canvas-editing`     | Selection                                                     | 10.4                                                                                      |
| `canvas-editing`     | Context menu                                                  | 7.7, 7.8, 7.9                                                                             |
| `canvas-editing`     | Note panel                                                    | 7.10, 10.3                                                                                |
| `canvas-editing`     | Context menu pointer focus                                    | 7.8                                                                                       |
| `canvas-layout`      | Nodes have a maximum width and wrap their titles              | 7.1, 7.2                                                                                  |
| `canvas-layout`      | Collapsed nodes hide their subtree                            | 7.3                                                                                       |
| `chat-panel`         | The 对话 button opens a docked chat panel                     | 8.2, 10.3                                                                                 |
| `chat-panel`         | 清空对话 clears the map's history after confirmation          | 8.2                                                                                       |
| `chat-panel`         | Chat notices use fixed texts                                  | 8.3                                                                                       |
| `chat-panel`         | The panel shows when AI is unavailable                        | 8.3                                                                                       |
| `text-import`        | The node menu imports pasted text under a node                | 7.7, 7.8, 8.1                                                                             |
| `map-persistence`    | Editor header shows the save status                           | 6.2, 6.3                                                                                  |
| `map-persistence`    | Leaving with unsaved changes asks for confirmation            | 6.8                                                                                       |
| `map-persistence`    | Save failures are visible                                     | 6.2, 6.3                                                                                  |
| `map-library`        | Create a map                                                  | 5.2                                                                                       |
| `map-library`        | Readable list presentation                                    | 5.1                                                                                       |
| `provider-settings`  | Settings page                                                 | 4.3, 4.4                                                                                  |
| `account-admin`      | Admin password reset                                          | 4.5                                                                                       |
| `naming-guard`       | CSS Modules under src are rejected                            | 11.1                                                                                      |
