# mindsprout

## 0.5.0

### Minor Changes

- 99e35ed: 导图接口支持可选的 `map.layout` 字段，取值为 `LR`（向右）、`TB`（向下）或 `BOTH`（左右展开）。旧导图可继续省略该字段，默认向右。恢复历史版本时保留导图当前的布局设置。
- 42cbc5a: 新增 `POST /api/ai/material`。粘贴文本或上传 DOC、DOCX、MD、PDF、TXT 后，可以先查看模型目的地、材料范围与最多调用次数。确认前不调用模型。资料或模型配置发生变化时，需要重新确认。
- 201094c: 画布按导图保存的方向显示连线和折叠按钮。向下布局的按钮位于节点下方，双向布局的分支按钮朝外。未设置方向的导图仍向右展开。
- 8f69ba6: SVG 和 PNG 导出跟随当前导图的布局，即使尚未保存也能按向右、向下或双向排列。图片包含折叠分支中的全部节点，并保留浮动树的位置。
- 50151ef: 编辑器新增「视图与操作」，可切换从左向右、从上向下和左右展开三种布局。窄屏从「更多」进入。每张导图独立保存布局，无需配置 AI。

### Patch Changes

- 509256c: 拖动节点时暂时禁止切换布局。导图被替换或节点重新排布后，松开鼠标或手指不会按旧位置移动节点。
- 6ac467b: 从空图或选中节点导入文本时，AI 会收到更明确的要求，合并重复内容，区分草案与后续更正，并保留关键决定、例外条件以及数值对应的对象、单位和时段。
- f8e2ad7: 多选拖拽节点时，向下布局按从左到右的顺序追加或分离节点，向右和双向布局保持从上到下的顺序。位置重合时按原树顺序排列。
- ab14c6e: 导图方向改变后，画布会按可见节点的实际尺寸居中适配一次。如果已手动平移或缩放，画布会保留当前视图。
- 7a1ea73: 从主题生成导图时，AI 会收到更明确的要求，按同一标准划分同级分支，在各分支下给出具体行动或例子，避免重复标题和同义项。

## 0.4.0

### Minor Changes

- 54551f8: 登录后可通过 `POST /api/auth/password` 修改自己的密码。修改成功后，当前会话保持登录，其他设备上的会话失效。
- e264b9e: 在画布、编辑器顶部或对话面板内按 Ctrl+/（Mac 上按 Cmd+/）可开关对话面板。关闭后焦点回到画布，正在进行的 AI 会话会继续运行。
- 72f33a8: 在画布上选中一个有子节点的节点后，按 Ctrl+.（Mac 上按 Cmd+.）即可折叠或展开子节点。右键菜单会显示快捷键提示，每次操作都可以单独撤销。
- f6b97b6: 打开导图时，编辑器会检查 AI 配置。未配置时，生成、导入、节点生长和对话入口会显示“AI 未配置”。检查期间仍可手动编辑和保存。
- 56fa13e: 空白导图的主题表单旁会列出开始方式。未配置 AI 时，只显示手动搭建的方法和“去模型设置”链接。
- 4d25004: 没有对话记录时，面板会提供三个示例问题。点击示例会替换输入框里的草稿，确认后可按“发送”。
- 7c869ae: 导图列表为空时，页面会介绍如何用 AI 生成导图或从空白导图开始编辑。点击“新建导图”即可开始。
- 55aa6c7: BREAKING CHANGE: 新数据库不再自动授予首位注册用户管理员权限。请在注册前设置 `ADMIN_USERNAME`，只有用户名完全匹配且尚无管理员时才会授予权限。留空则所有注册账号均为普通用户，已有管理员不受影响。已注册的账号可按 `docs/engineering/database.md` 中的步骤提升权限。
- 69ea228: 在画布上选中一个节点后，按 Shift+Enter 即可编辑备注。窄屏下会打开备注抽屉。右键菜单的“编辑备注”旁也会显示这个快捷键。
- b192bab: 打开对话面板时先显示最近 50 轮对话。在列表顶部选择“加载更早”即可查看之前的记录，当前阅读位置保持不变。
- eee280e: 在模型设置页可以修改自己的密码。修改成功后，当前会话保持登录，其他设备需要重新登录。
- 4e3ce34: 在编辑器的“导出”菜单选择“PNG 图片”，即可下载展开全部节点的导图。默认以两倍分辨率导出，大图会自动缩小以适应浏览器画布限制。
- 3a03640: 注册时需再次输入密码。密码不足 6 位或两次输入不一致时，表单会在对应输入框旁提示。已有账号登录方式不变。
- 95351ae: 新用户注册时，密码长度须为 6 到 256 个 UTF-16 代码单元。已有账号仍可用原来的短密码登录。
- 3437045: 在版本历史中确认恢复后，编辑器会先保存当前修改，再恢复所选版本。恢复期间无法重复操作，导图标题和对话记录保持不变。
- 064c39c: 在编辑器的“导出”菜单选择“SVG 图片”，可以下载展开全部节点的导图。图片包含浮动主题，配色不随界面主题变化。
- 5b00325: 在编辑器中将当前导图导出为 Markdown 或 OPML。窄屏下从“更多”菜单选择“导出”。文件包含折叠节点下的内容、备注和浮动根，保存中的修改也会写入文件。
- c44dc94: 生成导图、导入文本或生长节点时，如果 AI 提供的节点超过上限，编辑器会在完成后提示超出的部分未加入导图。已生成的节点保留在导图中。
- 3e019ff: 在编辑器中选择“版本”查看历史版本的保存时间和节点数。窄屏下从“更多”菜单打开。

### Patch Changes

- e0d8072: 管理后台 uses the shared layout, button and input in the light and the dark theme: the user list, 重置密码, the status and error lines and the 临时密码 box. What the page does is unchanged. Every shared button and input now has 6px corners, and the light theme's border colour is a shade darker.
- 5c56f20: 重置密码 on 管理后台 now asks through the shared confirmation dialog instead of the browser's confirmation, with the same sentence naming the account and the buttons 重置 and 取消. 取消 and Escape send nothing and return focus to that account's 重置密码; 重置 resets the password as before, and closing the 临时密码 box still returns focus to the account's 重置密码.
- b944ece: 登录 and 注册 use the shared input, label and button in the light and the dark theme. Each label sits above its field. What the forms do is unchanged: text typed before the page finishes loading is kept, a submission before loading still reaches the readable notice, and the links between the two forms keep the return address.
- 2a0eabe: A chat failure that happens while the chat panel is open now shows inside the panel, above the message input, instead of as a notice over the canvas; the texts are unchanged. It has its own 关闭提示, stays when the panel is closed and opened again, is replaced by a newer chat failure and goes as soon as the next message is sent; dismissing it puts the cursor back in the message input, also in the chat drawer below 640 px. A failure that happens while the panel is closed is still a notice over the canvas and stays there when the panel opens. Session expiry is always a notice over the canvas, and an AI-not-configured answer with the panel open shows only the panel's AI 未配置 line.
- 653cbe0: 用键盘选择“加载更早”时，焦点会移到对话记录，阅读位置保持不变。在窄屏上，加载中或读完最后一页后都可以直接按 Escape 关闭对话并回到画布。
- aac57dc: The chat panel has a header with the title 对话 and a 关闭对话 button, which closes the panel as the 对话 toggle does and puts focus on the canvas; a running chat keeps going and 停止生成 stays in the editor header. 清空对话 now asks through the shared confirmation dialog with the same sentence, 清空 and 取消: 取消 and Escape send nothing and return focus to 清空对话, and a press outside leaves the question open. The panel, its list and its composer use the shared text area and buttons in the light and the dark theme.
- 64d3082: A node with children has a collapse button just right of it. On a collapsed node it shows how many nodes are hidden and is always there; clicking it expands the node. On an expanded node it appears while the node is selected or the pointer is over it; clicking it collapses the node. Each click is one undo step, the same as 折叠子节点/展开子节点 in the node menu, and it does not change which nodes are selected. The button does nothing while AI is generating or a title is being edited, and Tab does not stop on it; from the keyboard, use the menu item.
- a61d8af: A greyed-out item in the node menu (right-click on a node) now says why it is unavailable, in small text beside its name: for example 删除 on the primary root shows 主根不能删除, and AI 生长 with several nodes selected shows 选中了多个节点. Screen readers read the reason as the item's description, after its name. Items that can be used show no reason, and what each item does is unchanged.
- 76ab043: The node menu (right-click on a node) looks like the app's other menus in light and dark mode. 设置颜色 and AI 生长 now open their choices in a menu of their own beside the item, each marked with an arrow, and the menus stay inside the window on small screens. The ten items and what they do are unchanged.
- a4631bc: Tab and Shift+Tab on the canvas no longer stop on the lines between nodes, which offer no action. Every other stop Tab reaches on the canvas is unchanged.
- 3c821bf: The editor header keeps one order: 返回导图列表, the map title, a place for the save status, the AI status, 对话 and the session menu. A long map title stays on one line and ends in an ellipsis; hovering shows the whole title. While any AI session runs, the header shows `AI 正在生成…` beside 停止生成 in a place whose width is kept when no session runs, so the other controls no longer shift when a session starts or ends. 对话 and 停止生成 use the shared button in the light and the dark theme.
- 952b452: The editor header shows the save status between the map title and the AI status: 已保存, 保存中… while an edit is not stored yet, or 保存失败 with a 重试 button that saves the pending edit at once. A failed save no longer raises the 保存失败 notice, so the header status is its one signal. A save refused because the session expired shows 保存失败 with 重试 beside the session-expiry notice and its 重新登录 link; after signing in again, 重试 saves the edit and the notice disappears. The status keeps its size in every state, so the other header controls do not move.
- d43717a: 编辑器页头会随窗口宽度逐渐调整间距，避免窗口加宽到 768 像素时导图标题反而被截短。
- b9b96b1: A generation that fails after its first op now offers 撤销并重试 on its 生成中断 notice. It removes the partial result, gives the map back the title the generation replaced, puts the failed topic back in the topic input and closes the notice, without sending anything; press 生成 to try again. The button leaves the notice as soon as you undo the generation yourself, make another edit or start another AI action, and it does not come back after a redo. 生成失败 notices and the failures of growing a node, importing text and chat offer no such button.
- d164b19: 导入文本… opens the shared modal dialog in the light and the dark theme, titled `导入到「<node title>」` after the node it imports into; a node without a title reads `导入到「未命名节点」`, and a long title is cut short with an ellipsis on screen while screen readers hear it whole. A press outside the dialog no longer reaches the map and leaves the dialog and the pasted text in place; 取消 and Escape close it, and every close puts focus back on the canvas. What 导入 does is unchanged.
- 78bb95f: The field that opens when you rename a node looks like the app's other text fields in light and dark mode: a rounded border in the accent colour and its own background, so the text stays readable on a coloured node. Renaming works as before.
- dc49947: Reloading or closing the editor's tab while the header reads 保存中… or 保存失败 now raises the browser's leave confirmation; staying keeps the editor and its pending changes, and leaving may still lose them. At 已保存 the page leaves without asking, and 返回导图列表 never asks: it still saves the pending map as the editor closes.
- b771461: 导图列表 uses the shared layout, button and input in the light and the dark theme: the rows, 新建导图, 重命名, 删除, the inline rename form and the delete confirmation. Each row now shows its time as `更新于 <time>`. What the page does is unchanged.
- e4926d8: When 导图列表 cannot be read, the library now shows a status page: 无法读取导图列表, the sentence 请检查网络后重试。 and a 重试 button. 重试 reads the list again: the maps appear once the list can be read, the same page returns if it still cannot, and an ended session goes to the sign-in page.
- 636910c: Pending content shows one loading presentation, a small spinner beside its text: `正在打开…` while a map opens, `正在加载导图…` while 导图列表 loads and `正在读取用户列表` while 管理后台 loads its list. The texts and when they show are unchanged. While the map page itself loads it shows the same `正在打开…`, and the spinner stays still when the system asks for reduced motion.
- f290076: Below 640 px the chat panel opens from 对话 in the 更多 menu as a full-width drawer over the lower part of the canvas, instead of squeezing the canvas beside it. The header row and any editor notice stay usable above it, so 停止生成, 更多 and 关闭提示 keep working while it is open; the canvas behind it cannot be selected, edited or reached with Tab. It closes by 关闭对话, by Escape pressed inside it and by a press on the visible canvas, which selects nothing, each time with focus on the canvas; choosing 对话 again also closes it. At 640 px and wider the chat panel stays docked beside the canvas as before.
- 3822831: Below 640 px the editor header is one row: 返回, the map title cut off with an ellipsis, the save status and a 更多 button. 更多 opens a menu with 对话, 模型设置, the theme choice (浅色, 深色, 跟随系统, with the current one marked), 退出登录 and, for the administrator, 管理后台. While an AI session runs, 停止生成 stays in the row, so it can be pressed without opening the menu. From 640 px the header is unchanged, except that a refused 退出登录 now shows 请求失败，请重试 on its own line under the header row, at every width.
- 74d97aa: Below 640 px, selecting a node no longer opens the note card over the canvas. The note opens on request instead: choose 备注 in the 更多 menu (it needs exactly one selected node) or 编辑备注 in the node menu, and it appears as a full-width drawer over the lower part of the canvas with the cursor in the note field. It closes by 关闭备注, by Escape pressed inside it, by a press on the visible canvas, which selects nothing, and when 对话 is chosen in the 更多 menu; only one of the two drawers is open at a time. Closing it in any of these ways saves the typed note as one undo step, and a note left unchanged saves nothing. Choosing 备注 again keeps it open, and 停止生成 and 关闭提示 keep working above it. At 640 px and wider the note panel stays docked beside the canvas and opens on selection as before.
- fbfa1f3: A map node is at most 280 px wide. A longer title wraps onto more lines, a very long word breaks, and nothing is cut off. A line break or a run of spaces in a title still shows as one space. The primary root and every floating root show their title in a heavier weight, and a node detached as a floating root gets it at once. Node colours, the colour swatches in the node menu, the selection rectangle and the canvas background follow the chosen theme (浅色, 深色 or 跟随系统) instead of only the system setting.
- e683647: A route the app does not have now shows the app's own page instead of the framework's English 404: 找不到页面, the sentence 链接可能有误，或页面已被移除。 and the link 返回导图列表, in the light and the dark theme. The page is the same for every visitor and shows no session menu. A signed-out visit to an unknown route still goes to sign-in; a signed-out visit to a child path of `/native-auth/`, such as `/native-auth/login/child`, answers 404 with this page, and its link leads to sign-in.
- 5d093de: The note panel follows light and dark mode: in dark mode it now has a dark background and border instead of a white box. Its place, its size and how a note is saved are unchanged.
- cce22a1: The editor notice floats over the top of the canvas instead of pushing it down: the canvas and its nodes no longer move when a notice appears or is closed. It is coloured by its level in the light and the dark theme: red for a failure, amber for a warning such as 主根不能删除 or an expired session, and blue for information such as 精简完成：没有可精简的内容. The 重新登录 link now sits inside the session-expiry notice. The notice still stays until 关闭 is pressed, a newer notice replaces it or its cause is resolved, and the canvas toolbar and the note panel beside it stay usable.
- 5f70e39: 修复恢复历史版本时，保存重试失败可能导致旧内容再次覆盖恢复结果的问题。
- d6cae99: 模型设置's 清除配置 now asks first: `确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型`, with 清除 and 取消. 取消 and Escape send nothing and a press outside leaves the question open; 清除 clears as before. The Ollama hint now asks for an address the deployment server can reach (`http://<主机>:11434/v1`) instead of naming localhost.
- 7273af4: 模型设置 lays out one field per row with each label above its field, on the shared input, label and button in the light and the dark theme. Base URL and 模型 carry a `*`, and API Key does too while Anthropic 原生 is chosen. A problem found before sending now shows beside its field, one at a time; answers from the server and connection-test results stay under the form. The messages themselves are unchanged.
- c3d3db2: 新建导图 opens the newest untouched map titled 新导图 instead of creating another, so repeated presses no longer pile up empty maps. A map is untouched while its single root still reads 新导图 and has no children, note or colour, and the map has no floating roots; a stored conversation does not count. When no listed 新导图 is untouched, or a map cannot be read, 新建导图 creates a map as before.
- 9e65b8a: 修复同一张新导图被并发保存时，版本历史可能漏掉首次保存内容的问题。保存和恢复导图时，对话记录也可以同时写入。
- 3863866: The session menu uses the shared button and link look in the light and the dark theme: the username shows in the muted text colour, 管理后台 and 模型设置 are underlined text links, 退出登录 is the outlined button the editor header's 对话 uses, and 请求失败，请重试 shows in the error colour. The entries, their order and what they do are unchanged.
- c154346: 撤销, 重做 and 适应画布 in the canvas's top-right panel use the shared shadcn/ui button. Their names, when they are disabled and what they do are unchanged.
- ac14489: 登录 and 注册 tell a signed-in visitor who they are: above the form they show `已登录为 <username>` and the link 进入导图库 to the map library. The forms still show and still work, so signing in as another account or signing in again as the same account is unchanged, and there is no redirect. A signed-out visitor, or one whose session has ended, sees the forms as before.
- c8bf899: 找不到这张导图, 无法打开这张导图, 此导图由更新版本创建 and the admin page's 无权访问 now show as a status page: the heading, one sentence saying what happened and, on the map pages, the link 返回导图列表. On the admin page the existing 返回导图列表 link at the top stays the only way back. 无法读取用户列表 is unchanged.
- 7b83691: Each page names itself in the browser tab: `登录 · MindSprout`, `注册 · MindSprout`, `导图列表 · MindSprout`, `模型设置 · MindSprout` and `管理后台 · MindSprout`. The editor's tab shows `<map title> · MindSprout` and follows the map title when it is renamed or when a generation names the map. The library and 管理后台 keep their titles while their lists load, when a list cannot be read and on 无权访问. The not-found page and a map that is still opening or cannot be opened show `MindSprout`.
- cc4e780: Every page loads a global stylesheet with Tailwind CSS and the shared light and dark colour tokens. Its base reset removes the browser's default look from buttons, inputs, lists and headings on screens not yet restyled; what each control does is unchanged.
- 83697da: The app follows the system's light or dark setting from the first paint, on every page. A theme choice stored in the browser wins over the system, and an unknown stored value follows the system. There is no theme switch yet; screens not yet restyled may read poorly in the dark theme until their own update.
- 9843cc3: The session menu has a theme switch between 模型设置 and 退出登录: 浅色, 深色 and 跟随系统, with the current choice marked. The choice applies at once, is kept by this browser across reloads and sign-out, and is not stored with the account, so another browser starts by following the system. With 跟随系统 a change of the system setting applies while the page is open. The sign-in, registration and not-found pages have no switch and follow the stored choice or the system.
  
  A long username in the session menu is now cut off with an ellipsis after about 160 px, so the menu stays on one row; hovering it shows the whole name.
- 0d22a2d: The empty-map form, in both 主题 and 粘贴文本 mode, uses the shared input, text area and button in the light and the dark theme: 生成 and 导入 are filled with the primary colour and the 输入方式 radios take its accent. Both modes keep their rules: the 粘贴文本 box still opens three rows tall and resizes only in height, Enter in 主题 still submits, and the form never takes focus by itself.
- 1684d68: 修复确认恢复版本后键盘焦点移到页面主体的问题。等待保存或恢复时，按 Tab、Shift+Tab、Esc 或点击弹窗外部，焦点都会留在“版本历史”中。

## 0.3.0

### Minor Changes

- afe0fe5: The editor header gains a 对话 button that opens a chat panel docked to the right of the canvas: send a message to discuss the map with AI and let it edit the map, press 停止 to end a reply early, and use 清空对话 to clear the map's conversation after a confirmation.
- d877201: The node menu gains 导入文本…: paste a text into its dialog and press 导入 to have AI distil it into branches under the right-clicked node.
- fc3f9ef: The model settings page gains an optional 上下文长度（tokens） field: enter your model's real context limit, or leave it empty to use 500000.
- a7dac0a: The empty-canvas form gains a 粘贴文本 mode beside 主题: paste a text and press 导入 to have AI distil it into the new map.

### Patch Changes

- e3cfaa3: The chat panel's conversation list shows the newest turn: it scrolls to its end when the panel opens, when the stored history finishes loading and when you send a message. While a reply streams in, the list follows it only if you are at the end; if you have scrolled up to read earlier turns, the list stays where you are.
- 40d5a20: When a chat turn ends while the chat panel is open, whether it completes, is stopped with the panel's 停止 or fails, focus returns to the message input, so keys pressed after the turn go to the input instead of editing the selected node. The header 停止生成 hands focus to the canvas.
- c42cf17: `POST /api/ai/import` now refuses a pasted text too large for the model's context length before calling the AI provider: the stream ends with `error` `context-too-large` and no nodes are added.
- 6128b4d: Stop counting platform AI requests: `POST /api/ai/generate` and `POST /api/ai/grow` no longer answer 429 `quota-exceeded`, so a user's repeated generations and Grow actions are never refused for their number.

## 0.2.0

### Minor Changes

- 562e356: Add framework-independent account registration, sign-in, session resolution and sign-out with exact credential bounds and fixed thirty-day sessions. Session issuance atomically binds to the registered or verified credential so password reset invalidates existing sessions and prevents stale issuance. Interrupted registration fails internally while retaining the account and its replacement credential.
  
  Add administrator-only account listing and password reset. Reset returns a temporary password and atomically replaces the credential while ending all of the target's sessions, including the administrator's own sessions on self-reset. Other accounts remain unchanged; non-admin actors are refused before any port operation.
  
  Add Node crypto adapters for asynchronously salted scrypt password hashes with a fixed resource profile, canonical credential verification and timing-safe key comparison. Malformed hashes and verification failures refuse authentication; hashing failures propagate. Session tokens use 32 random bytes and temporary passwords use 12 random bytes, encoded as base64url.
  
  Add injected-client Postgres account and session repositories. First registration is serialized before admin assignment; exact duplicate usernames preserve existing credentials. Session tokens are stored as SHA-256 digests with strict supplied-clock expiry. Password reset and credential-bound issuance share a user-row lock, so reset either removes an issued session or refuses stale issuance while preserving other accounts.
  
  Add the account-to-map ACL and injected-client Postgres map store. Each operation uses transaction-local RLS identity; owner-scoped upserts preserve verbatim maps and isolate identical ids across users. Lists retain readable newer-version summaries while skipping null summary fields; only get rejects newer schema versions.
  
  Add GET `/api/auth/session`, returning only the current username and administrator flag or a generic unauthenticated response. Server composition lazily shares a five-connection Postgres pool, preserves opaque session cookies, and provides scoped HttpOnly cookie issuance and clearing with Secure in production. Unexpected failures return a generic internal error without logging credentials.
  
  Add POST `/api/auth/register` and `/api/auth/login`, returning only the username and administrator flag and setting the session cookie on success. Malformed JSON and non-string credential fields return `400 invalid-input` before account or session operations; exact-string bounds remain in the account core. Duplicate usernames return 409, invalid sign-in credentials return 401, and interrupted registration returns a generic 500 without a cookie or retry.
  
  Add POST `/api/auth/logout`, deleting the current session and clearing its cookie with an empty 204 response, including absent or unknown sessions. Register, login and logout share an application/json media-type guard that returns `415 unsupported-media-type` before reading the body or changing state. Logout failures return a generic 500 without clearing the cookie or logging secrets.
  
  Add authenticated GET `/api/maps` and `/api/maps/{id}` on the shared account Postgres pool. Lists preserve repository order; individual reads return a version-one map envelope, 404 for absent or other-user maps, or 409 with the stored unsupported version. Session denial precedes map access and dynamic parameters. Unexpected failures return a generic 500 without logging map content or credentials.
  
  Add authenticated PUT and DELETE `/api/maps/{id}` with the shared JSON media guard. PUT limits declared and streamed bodies to 1 MiB and validates the forest, version and path id before saving; invalid maps return 400 and oversized bodies return 413 without writing. DELETE is idempotent for absent or other-user maps. Both return empty 204 responses on success.
  
  Add GET `/api/admin/users` and POST `/api/admin/users/{id}/password-reset` through the shared account services. Only administrators can list public accounts in oldest-first order or reset credentials. Missing sessions return 401; reset requires JSON media type before authorization and rejects malformed or unknown target ids with 404. The temporary password appears only in the successful response body; no admin response changes cookies, including self-reset.
  
  Serialize development role bootstrap through a shared maintenance-database lock while keeping per-database migrations concurrent. Scratch database setup retains LOGIN credentials, role safety flags and application grants without racing updates to the cluster-wide role catalog.
  
  Add an HTTP MapRepository adapter with validated map envelopes, same-origin requests and a distinct session-ended error. Saves synchronously enter one ordered session queue; idle requests start synchronously and use keepalive for JSON bodies up to 60,000 UTF-8 bytes. Later reads and writes wait for earlier requests to settle, including failures; network and malformed-response failures remain visible errors. Queued unload saves remain best-effort. The browser provider shares one adapter per document and account binding across remounts and client-side navigation; rendering on the server issues no map request.
  
  Bind queued map requests to the invoking account using a non-secret exact-username binding cookie and header, while keeping the session credential HttpOnly. Login and registration set both scoped cookies; logout clears both. First-party requests always carry the binding header, with an empty value when the cookie is absent or empty. Credential-only legacy sessions fail closed before map access; same-account reauthentication establishes the binding and restores normal editing. The server rejects mismatched bindings before map access, preventing Alice's held or queued saves from entering Bob's store after same-document or new-tab account switches. Navigation opens a fresh adapter before exposing another account's ready state; same-account re-login preserves bound pending edits. Direct API calls without the optional header retain their existing behavior.
  
  Preserve pending editor changes when an HTTP save reports session expiry, with a persistent notice and a re-login link targeting a new tab and a return to the library. Other save failures remain visible and retry the complete map on the next edit or flush; successful saves leave notices until explicit dismissal. Current library and editor loads redirect expired sessions to login with the current pathname, while discarded loads cannot redirect.
  
  Add public `/login` and `/register` pages sharing a credentials form that posts exact usernames and passwords as JSON. Pending submissions disable the submit button; invalid input, incorrect credentials, taken usernames and request failures show inline errors without navigation. Successful authentication returns to a same-site `next` path or `/` when the target is absent or unsafe.
  
  Requests to protected pages without a `mindsprout_session` cookie redirect with 307 to same-origin `/login`, preserving the requested path and query in `next`. The proxy checks only cookie presence; session validity remains checked at the data. Sign-in, registration, API routes and reserved static/image assets bypass the proxy.
  
  Show the signed-in username and sign-out action on the home and editor pages, with administrator navigation visible only to the admin. Each menu mount loads its session once, including StrictMode replay. Successful sign-out returns to `/login`; request failures keep the menu visible with an inline error.
  
  Add an `/admin` page with the session menu, exact account usernames and creation times in API order, and an administrator badge. Refused users see a home link without account data; expired loads open a fresh login document returning to `/admin`. Other load failures show an error, and discarded loads cannot publish data or redirect.
  
  Each account row offers a confirmed password reset that ends all of that user's sessions. Pending resets and open password dialogs block further resets. The temporary password appears once in a selectable, read-only dialog and is discarded on close or reload. Expired resets clear account data and use the same fresh login document; other reset failures retain the list and show a generic error.
  
  Keep reset-test credentials out of failure artifacts and reporter errors with describe-scoped snapshot suppression and error redaction. Explicit reset screenshots mask the password input; unrelated tests retain their diagnostics.
- 46ba57c: Delete selected canvas subtrees with Delete or Backspace as one undo step. The primary root stays protected while selected descendants and floating roots remain deletable; selecting the primary root shows “主根不能删除”. Undo restores complete subtrees, their order and floating positions. Text editing, composition and modified keys retain their native behavior.
- 74fe7fb: Select canvas nodes with click, Shift+click, or an enclosing drag rectangle. Use Ctrl/Cmd+A to select visible nodes, Escape to clear selection, and arrow keys to navigate from the last-clicked primary node. Text focus and composition keep their native shortcuts; panning preserves selection. Selection is session-only and does not save or alter the map.
  
  Space panning preserves selection even when focus is outside the canvas and resets on window blur. Drag rectangles accept only the primary left mouse pointer; touch gestures remain available for panning.
- 1106400: Undo and redo map edits with Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z or the canvas buttons 撤销 and 重做. Button availability follows session history, which is cleared on reload without losing saved map content.
  
  Text editing and IME keep native keyboard behavior. A toolbar pointer gesture that starts while naming a node only finishes that editor; it does not also consume map history. Cancelling an unnamed creation preserves earlier edits and redo entries, and the next idle activation works normally.
- b76d32b: Drag selected top-most subtrees together, preserving their relative positions when detaching to the canvas and appending them in visual order when attaching to a node. Each accepted drop is one undo step. Primary-root, self and descendant refusals reset the entire group without changing history or saving the map. Native cancellation stops all previews and edge autopan; a fresh gesture remains available after map, layout or editing changes.
- e18fc5b: The node context menu offers AI 生长 with 展开、换个角度、精简、举例. Select one node and press Ctrl/Cmd+Enter to expand it.
- d077e3f: Rename existing nodes by double-clicking or pressing F2 on the canvas. F2 edits only the last-clicked primary node and preserves a multi-selection. Enter saves, Escape discards, and leaving the input saves without moving focus away from its destination.
  
  Titles accept any length, including 200 characters, and nonempty text is saved verbatim. Blank or unchanged titles leave the existing title and history untouched. Input composition and native text shortcuts do not trigger canvas actions; IME confirmation marked by keyCode 229 keeps the title draft open even after composition ends. Hidden or deleted edit targets discard their drafts. Committed renames use the existing undo history and browser autosave.
- f1ccd22: Create nodes from a single canvas selection: Tab adds the last child; Enter inserts the next sibling, or a child on a primary or floating root. The new node is selected and its title input receives focus once visible. Collapsed parents expand for naming.
  
  Naming and creation form one history entry. Empty or whitespace-only titles and Escape discard the creation, restore the prior selection and re-collapse its parent. Provisional nodes are not saved; named nodes use browser autosave. Modified or repeated keys, text entry and IME confirmation do not create nodes. Undo buttons and keyboard shortcuts are not introduced by this change.
- cafad64: Rename maps from the library with an explicit title form, or permanently delete them after confirmation. Rename updates the title and last-updated time without changing the tree or creating an undo step. Successful renames move into the library's newest-first order; failed mutations retain the saved row and allow an explicit retry.
  
  Newer-version maps refuse rename with “此导图由更新版本创建”. Every listed map can be explicitly deleted, including newer or odd-version records, without reading or migrating its contents. Records without readable summary metadata remain hidden and cannot be deleted through the library.
- 5e3fdcc: Open a stored map at `/maps/<id>`: the editor shows the map title and the canvas, and saves pending edits when the page is hidden or left. An unknown id shows "找不到这张导图", a map from a newer version shows "此导图由更新版本创建", and an unreadable map shows "无法打开这张导图", each with a link back to the library. Opening a map never changes it.
- 3329da6: Browse saved maps on `/` with titles and last-updated times, newest first, and open a map from its list entry. An empty library offers 新建导图, which saves a map titled 新导图 with one root of the same name before opening its editor. Creation accepts only one pending attempt; a failed save keeps the library visible and permits an explicit retry. Loading and read failures have distinct states rather than appearing as an empty library.
  
  Leaving the library or switching its repository suppresses late create navigation and error UI without cancelling the save; a committed map remains available on the next visit.
- db4d0ef: Right-click a node to add a child or sibling, rename, delete, collapse or expand, or detach its subtree in place. Delete uses the selected set when the target is selected; other actions use only the target. Root restrictions protect the primary root, and undo restores each completed action. Menus support keyboard navigation and preserve selection when dismissed. Color and note actions are not included.
- 84f0593: Keep editing when browser storage cannot open by sharing one in-memory repository across library creation and editor navigation. The editor shows a persistent 未保存到浏览器 banner; fallback maps last only until the document is reloaded. Unavailable reads show the banner and an error rather than pretending the map does not exist.
  
  Show the current editor notice, including 保存失败 after a failed write, with explicit dismissal. Failed saves retain edited text; generic write failures do not switch repositories. Notices have no automatic dismissal timer, so a replacement message is not cleared by an older notice.
- a6b5de3: Drag one node onto another to append its subtree, or onto empty canvas to detach or reposition a floating subtree. Placement preserves the pointer's grab offset, and one undo restores the original tree and position. Self, descendant and primary-root drops snap back without saving or adding history. Editing, pan gestures and multiple selections do not move nodes; group drag is not supported.
- 6b65243: Generate a map skeleton from one topic. On an empty map the editor shows a 主题 input and 生成 above the canvas; 停止生成 ends a running generation and keeps the nodes already added. Leaving the editor during a generation stops it and saves the partial map. Without a configured AI provider the form shows AI 未配置 for the rest of the editor visit, and manual editing is unaffected.

### Patch Changes

- f73d76b: Add the `AI_DAILY_QUOTA` server environment setting with a default of 200 and positive-integer validation.
- 9ce3a46: Keep provider settings requests bound to the account that opened the form, rejecting stale-tab operations after an account switch.
- 1217e88: Nodes slide to their new positions over 200 ms when the layout changes, and new nodes fade in. A dragged node follows the pointer without delay. With the system's reduce-motion setting, nodes move and appear without animation.
- 758a5e5: Set or clear six node colors from the keyboard-accessible 设置颜色 submenu. Color changes apply to the whole selection when the target is selected, including selected descendants, and one undo restores the previous colors. Node colors adapt to light and dark modes and remain visible while selected.
- ab4c9fd: Edit a selected node's plain-text, multiline note in the side panel, or choose 编辑备注 from its context menu to select the target and focus its note. Typing stays local until blur; clearing the field removes the note. Note indicators, one-step undo/redo, and browser persistence reflect each committed edit without changing other nodes.
- 6474a14: Bound each user-selected provider's successful generation stream to 8 MiB while preserving incremental delivery and the existing 64 KiB error and connection-probe limits. Overflow cancels the upstream body and fails without platform fallback; platform provider behavior is unchanged.
- 180c0cd: Distinguish the collapsed-node 展开子节点 / 折叠子节点 controls from AI 生长 → 展开 so menu activation and assistive technology no longer confuse revealing existing children with starting Grow.
- 009bc92: Explain every provider Base URL rule when Test or Save rejects it: a valid http:// or https:// URL, at most 2048 characters, and no surrounding whitespace, control characters, query, or fragment.
- a20f62c: Clear the editor’s save warning and re-login link when the current edits save successfully, without hiding unrelated notices or a newer edit’s failure.
- d079f62: Correct provider settings documentation and mark the provider-settings and map DELETE request bodies optional in OpenAPI, matching the handlers while preserving their JSON Content-Type checks.
- 0fdb1f7: Reject an existing application role with SUPERUSER or BYPASSRLS during schema provisioning without changing its privileges. Refuse production-mode test resets before opening a database client. Fresh-clone setup waits for PostgreSQL health and provisions the application login before starting development.
- 9ec663d: Preserve login and registration credentials entered before the page becomes interactive, including when editing the other field or retrying a failed submission.
- 2649cd6: Refuse to open a map for editing when its stored ID differs from the requested map URL. Show the existing unreadable-map message and return link without repairing, moving, deleting or overwriting either the source record or another map. Matching-ID maps retain normal editing and autosave.
- 6462d50: Add a keyboard-accessible 返回导图列表 link to the editor header so users can return to their maps even when opening a map directly. Returning after an edit preserves the editor’s existing autosave behavior.
- c8ffb1d: Increase the default AI generation time limit to 120 seconds for slower local and self-hosted models.
- 8860052: Show map rename and permanent-delete controls inside the selected library row so maps with the same title stay distinguishable. Name the selected account in admin password-reset controls and confirmations.
- 9e091e3: Open untouched maps with their measured content framed and new single-root maps at 100% zoom. Oversized maps open centered at the 25% zoom limit. Navigation or editing takes precedence over delayed framing. Creating or editing an off-screen node pans it into view without changing zoom or saving the viewport.
- fae3473: Show the persistent 未保存到浏览器 banner in the map library when browser storage cannot open. Session maps remain available through library creation and editor navigation, including named child nodes; reloading an editor URL clears the session and shows not-found with the banner.
- 8f7f337: Reject AI generation, registration, and login JSON bodies over 16 KiB with 413 before provider or account work.
- 9844871: Add a keyboard-accessible 返回导图列表 link to the admin page so administrators can return to their maps even when opening `/admin` directly. The link appears while the account list loads, when it is shown or cannot be read, and replaces the refusal state's 返回首页 link; non-administrators still see no account data.
- a91f4ab: Link sign-in and registration so users can switch forms and still return to the page they requested after authenticating.
- 0756126: Show Chinese color names and swatches that match node colors in light and dark themes. Stored color tokens remain unchanged.
- 2c3a9fd: Show map update times and admin account creation times in Chinese using the browser’s local time zone.
- ff9bac0: Preserve keyboard navigation and Escape dismissal after pressing disabled node-menu items or menu padding, while retaining enabled menu actions and native title-input context menus.
- 7f45d82: Repair native development resource registration after cache restoration on macOS arm64 and Linux x64 GNU, preventing repeated editor reloads while preserving normal HMR and the existing readiness deadline. The same-version native packages carry explicit source and build provenance; the separate upstream SPA-only HMR subscription limitation remains.
- 6700d88: Resolve `POST /api/ai/generate` providers per signed-in user, return 503 `provider-settings-unavailable` when saved settings cannot be used, and tag generation stream errors with their `platform` or `user` source.
- 2b9ee24: Prevent AI 精简 from saving outline escape sequences when a model echoes unchanged child text, and tell all Grow actions to return plain-text tool arguments.
- 5c057cf: Keep successful sign-out at `/login` even if a pending library or administrator request reports an expired session.
- b68b9f7: Add authenticated `GET /api/settings/provider` and `DELETE /api/settings/provider` endpoints for reading and clearing configurations with `hasKey`-only responses, including without the encryption secret.
- 40ea404: Show a readable retry screen when login or registration is submitted before JavaScript is ready. These submissions do not sign in or create an account.
- 980faf3: When a generation completes, is stopped or fails after adding nodes, keyboard focus returns to the canvas, so Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z work without clicking the canvas first. Focus the user moved elsewhere during the generation stays where it is.
- 236cc24: Reject provider base URLs with surrounding whitespace, control characters, query strings, or fragments before saving or testing them.
- ee0c5b8: Add authenticated `PUT /api/settings/provider` for saving a provider configuration with an 8 KiB request cap, validation-before-availability errors, and `hasKey`-only responses.
- 4628a01: Add a signed-in `/settings` page for provider configuration and link it from every signed-in account menu.
- 1b8290a: Style the map library and admin account list with bullet-free rows, clearer timestamps and controls, and inline map rename and delete panels that stay with the selected row.
- d5d5029: Add authenticated `POST /api/settings/provider/test` for checking an unsaved provider configuration with an 8 KiB request cap, stored-key rules, no-network mock support, and fixed key-safe connection results.
