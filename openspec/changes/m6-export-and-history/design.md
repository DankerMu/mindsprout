## Context

M5 left the product feature-complete for editing and AI, with these gaps (verified in the code on 2026-12-11):

- `src/contexts/export/{domain,application,infrastructure}/` hold only `.gitkeep`; there is no `acl/`.
- `PUT /api/maps/{id}` upserts one row (`map-store.ts` `put`); nothing keeps the content it overwrites.
- `GET /api/maps/{id}/chat` runs `select … order by id` with no limit. The model-side history (`modelView`) is a separate query and is not touched here.
- `validateCredentials` (`account/application/auth.ts`) is shared by registration and sign-in: 1–64 for the username, 1–256 for the password. The first registrant becomes admin (`not exists (select 1 from users)`, backed by the `users_single_admin` index).
- Caps drop nodes silently (`op-assembler.ts`, `grow-assembler.ts`); `done` is `{}` for Generate, Grow and Import, and `GenerateDone` is `additionalProperties: false` in `schemas/openapi.yaml`.
- The editor store sets `aiUnavailable` only after an AI request fails with `ai-unavailable`.
- Canvas keys are handled on the canvas wrapper (`selection-input.tsx`); no editor-level key handler exists.

`m6-ui-foundation` (Epic #659, design D1–D17) rebuilds the surfaces this change extends. Its header order (D9) reserves a slot for "export, versions"; its notices have levels (D11); its narrow layout puts header controls in an overflow menu (D13); its nodes wrap at 280 px (D8). This design names those decisions as "UI-D9" and so on.

## Goals / Non-Goals

**Goals:**

- Export a map as PNG, SVG, Markdown and OPML from the editor, in the browser.
- Keep up to 20 versions per map on save, and restore one in place.
- Page the chat history the panel reads.
- Let a user change their own password; require 6 characters for new passwords; name the admin by `ADMIN_USERNAME`.
- Tell the user when a cap cut AI output short, and that AI is not configured before they try.
- Three shortcuts and three empty-state guides.
- Record the owner's "not in v1" decisions that close pending items of decisions 0023 and 0055.

**Non-Goals:**

- Export from a library row, copy as Markdown, or an export API route. Revive when a user asks.
- Notes, the collapse state or the dark theme in images.
- Colours in Markdown or OPML.
- A version preview, a manual "save version" control, version names, or time-based expiry. Revive when a user asks.
- A retention cap on chat history.
- A forced password change after an admin reset; password recovery by email.
- OAuth and email login; a registration switch or invite codes; concurrent-edit protection. Each is recorded as not built, with its revive condition (D12).
- Shortcuts for 换个角度, 精简 and 举例; a shortcut help panel; a first-use tour.
- Any change to what the model sees of the chat history, to the caps themselves, or to Chat's `done` payload.
- Deployment, SSRF and login throttling: `m6-intranet-release`.

## Decisions

### D1. Export lives in the export context and runs in the browser

- `src/contexts/export/domain/` holds pure functions over the context's own read model, a tree of `{ id, title, note, color, children }` per root. `id` is the map's node id as a plain string: the key that ties a size and a position to a node. The read model carries neither `collapsed` nor a position.
- `src/contexts/export/acl/map.ts` is the only file that imports the map context; `.dependency-cruiser.cjs` already admits exactly this door. It offers three things:
  - the conversion of a `MindMap` into the read model;
  - the expanded layout: given the map and a size per node id, it calls `layoutForest` with those sizes and with every node treated as expanded, and returns an export-owned layout, positions and sizes keyed by node id. Floating roots keep their stored positions because `layoutForest` reads them from the map. The map is not changed;
  - the node geometry constants of `map/application/layout` (maximum width, horizontal padding, minimum width and height), re-exported so their values keep one home (UI-D8).
- The ACL does not re-export `layoutForest`. That function takes a `MindMap`, keys by `NodeId` and skips the children of a collapsed node, so the read model cannot feed it, and `domain-is-pure` forbids the domain from importing `acl/` in any case.
- The editor passes its in-memory map, saved or not. No API route, no server code.
- A browser adapter in `src/components/` owns what a pure function cannot: text measurement, reading the palette, rasterising, and the download (a `Blob` and an `<a download>`). It is also the one place that composes an image export: read model (ACL), node sizes (domain), expanded layout (ACL), SVG (domain). The domain receives the geometry values, the measure, the palette and the layout as arguments.
- Alternative rejected: `html-to-image` (TECH §2). Its SVG is the page's HTML inside `<foreignObject>`, which image editors and other mind-map tools do not read.

### D2. Markdown and OPML

Both carry every node, collapsed or not, in tree order: the primary tree first, then each floating root in `roots` order. Colours are not exported. Output is UTF-8 without a BOM, LF line endings, one trailing newline, and byte-stable for the same map.

**Markdown.**

- Each root is a `# <title>` line. A root's note follows as a paragraph.
- Every other node is a `- <title>` list item, indented two spaces per level below its root's children. A note is the item's continuation paragraph: a blank line, the note's lines indented to the item's content column, a blank line.
- A blank line separates a root's heading, its note, its list and the next root. Where two blank lines would meet, one is written; the file ends with one newline and no blank line.
- The map title is not written; a root's title is its heading.
- A line break inside a title becomes a space.
- Titles and note lines are escaped so they read as text. One rule for every title and every note line, with no exception: leading spaces and tabs are not written; then a backslash goes before each of ``\ ` * _ [ ] < > # & ~ = $ % | ^ :``, before the `.` of every `www.` in any letter case, and before a leading `-`, `+` or the `.` or `)` that follows leading digits.
  - Why the longer list: `~~~` opens a code fence, `===` under a line makes a heading, `|` makes a table, four leading spaces make a code block, and Obsidian reads `==`, `$`, `%%` and a trailing `^id` as its own syntax. Backslash escapes of ASCII punctuation are CommonMark; that Obsidian honours them for its own syntax is part of the owner's check (D16).
  - Why `:` and `www.`: a web address is escaped like any other text, and GitHub Flavored Markdown links a bare `https://…` or `www.…` from the raw line. An address escaped only inside (`https://a.com/?x\=1`) is still linked, with the backslashes in its text and its target. A backslash before the `:` or the `.` removes what starts the link, so the address shows as typed and is no link. A mail address (`name@host`, with a `mailto:` or `xmpp:` right before it) needs nothing more: no escape stops its link in cmark-gfm, and its text shows as typed, as a link or as text.
  - Alternative rejected: write an address unescaped. Under CommonMark alone, which the product's own renderer is, the address is no link, and its `*`, `_`, `[` and `` ` `` can start syntax. It also needs an address grammar that agrees with every renderer's.
  - Alternative rejected: keep the short list and publish the rest as a limitation. A note that holds `~~~` would then turn the rest of the file into code.
- An empty title yields `#` or `-` alone, with no trailing space; a title of only spaces and tabs is empty. An empty note is not written, and a note of only blank lines is empty. In a note, CR LF and CR become LF, and a blank line stays a blank line inside the item.

**OPML.**

- OPML 2.0: an XML declaration, `<opml version="2.0">`, a `<head>` with `<title>` holding the map title, and a `<body>` with one top-level `<outline>` per root.
- Each node is `<outline text="<title>">`; a node with a note has `_note="<note>"`. Children nest.
- The declaration is `<?xml version="1.0" encoding="UTF-8"?>`. A node without children is a self-closing `<outline …/>`. `text` precedes `_note`. An empty note writes no `_note`.
- `& < > "` are escaped in attributes and in `<title>`; in an attribute a line break is `&#10;` and a tab is `&#9;`; CR LF and CR become one line break; characters XML 1.0 forbids are dropped.
- Two-space indentation. The head carries no date.

### D3. Image geometry

- The image shows the primary tree and every floating root with every node expanded, whatever the collapse state, zoom or pan.
- **Titles wrap.** The export measures text itself: the adapter gives the serialiser a `measure(text, bold)` function backed by a canvas 2D context set to the export font. A title wraps at the wrap width: the layout module's maximum node width less its horizontal padding, both read through the ACL (D1). The export states neither value itself; today they are 280 px (UI-D8) and 24 px, so the wrap width is 256 px, and the spec's scenarios use that value. A title wraps between words where there are spaces and between characters otherwise; a word wider than the line is broken. A line break inside a title counts as a space, and spaces at a wrap point are dropped. An empty title has a box of the minimum size and a `<text>` with no line. The export's line breaks are its own and need not equal the browser's on the canvas.
- **Sizes.** A node box is its widest line plus the horizontal padding wide and 20 px per line plus 12 px high, at least the minimum width and height. Padding and minimums are the layout module's constants, read through the ACL: 24 px and 48 × 32 px today. The 20 px line height and the 12 px are the export's own.
- **Positions.** The ACL's expanded layout (D1): the forest layout function the canvas uses, called with these sizes and with every node treated as expanded. Floating roots keep their stored positions, so with everything expanded a floating tree can overlap another tree, as it can on the canvas.
- **Font.** `14px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`; roots at weight 600, as UI-D8 draws them heavier. The SVG names the same family.
- The image is the bounding box of all nodes plus 24 px on each side.

### D4. SVG

- Elements: one white `<rect>` as background, one cubic Bézier `<path>` per edge from the parent's right middle to the child's left middle, and per node a `<rect rx="6">` and a `<text>` with one `<tspan>` per line. No `<foreignObject>`, no script, no external reference, no CSS variable.
- **Edge curve.** From (sx, sy) to (tx, ty) the control points are (mx, sy) and (mx, ty) with `mx = (sx + tx) / 2`. The canvas draws React Flow's default edge between a right and a left handle; for a target to the right of its source that edge puts both control points at half the horizontal distance, and the left-to-right layout never puts a child left of its parent. React Flow's other branch, for a target left of its source, is therefore not reproduced.
- A node's fill is its colour mark's light value, or `--export-background` without one. Border, edge and text colours are fixed.
- **Palette.** `src/app/globals.css` gains export palette variables, hex values defined once on `:root` and overridden by no theme: `--export-background`, `--export-foreground`, `--export-border`, `--export-edge` and `--export-node-<colour>` for the six colours. The light theme's six node tokens refer to the `--export-node-*` variables, so each colour has one home. The adapter reads the variables from the document and hands the serialiser a palette; the serialiser writes them as hex. No colour literal enters a `.ts` or `.tsx` file other than a test, which keeps `ui-foundation` "Semantic colour tokens serve both themes" true.
- The notes, the note indicator, the collapse control and the selection are not drawn.
- Text is escaped as XML.
- **Limit.** An SVG is drawn with the viewer's fonts. On a machine whose fonts differ from the exporter's, a title can overrun its box. The PNG has no such limit. README states it.

### D5. PNG

- The adapter loads the SVG as an image and draws it on a canvas at scale 2.
- The scale drops below 2 when needed so that neither side exceeds 16 384 px and the bitmap holds at most 16 777 216 pixels: `scale = min(2, 16384 / width, 16384 / height, sqrt(16777216 / (width × height)))`. The bitmap's sides are the image's sides times the scale, rounded down, at least 1.
- The side bound is the canvas limit of desktop browsers. The area bound is the one iOS Safari enforces (4 096 × 4 096): export is supported at phone width (D6), and a larger canvas yields no usable bitmap there. The area bound applies on every browser: one pure formula, the same PNG for the same map everywhere, and no user-agent test.
- Alternative rejected: try scale 2 and halve it until a bitmap appears. A canvas over the limit does not fail in one detectable way on every browser, so the retry cannot be relied on, and it cannot be tested without the device.
- If the browser still yields no bitmap, the export fails with the notice of D6.

### D6. The 导出 menu

- A menu button 导出 in the header slot UI-D9 reserves, before 版本 (D8). Items in order: `PNG 图片`, `SVG 图片`, `Markdown`, `OPML`. Below 640 px, 导出 and 版本 are entries of the overflow menu (UI-D13), in that order after the entries that menu already has; 导出 opens the same four items as a submenu.
- 导出 is disabled while any AI session runs, at every width.
- **File name.** `<map title>.<ext>` with `png`, `svg`, `md`, `opml`. Each of `/ \ : * ? " < > |` and each control character becomes `_`; the name is then cut to 100 code points before the extension; a title that is empty yields `mindsprout`. Control characters are U+0000–U+001F and U+007F–U+009F.
- **Types.** `image/png`, `image/svg+xml`, `text/markdown`, `text/x-opml`.
- A successful export shows nothing besides the browser's download. A failed one raises the `error` notice `导出失败，请重试` and downloads nothing.

### D7. Version storage

- **Table.** Migration `0007_map_versions.sql`: `map_versions (id bigint identity primary key, owner_id uuid not null, map_id text not null, roots jsonb not null, node_count integer not null, created_at timestamptz not null default now())`, a foreign key `(owner_id, map_id)` to `maps` with `on delete cascade`, an index on `(owner_id, map_id, id)`, row-level security enabled and forced with the owner policy `chat_turns` uses, and `select, insert, delete` granted to `mindsprout_app`.
- **A version is `roots` only.** It holds no title, and restoring one does not change the title.
- **Snapshot on save.** `put` runs in one transaction, as today. Before the upsert it locks the stored row. It stores the stored `roots` as a version when all three hold:
  - a row is stored (the first save of a map stores none);
  - the stored `roots` differ from the incoming `roots`, compared as `jsonb` in the database;
  - the map has no version, or its newest version is at least 10 minutes old by the database clock.
- **Retention.** After any insert the transaction deletes all but the newest 20 versions of that map. Versions go with the map by the cascade.
- `node_count` is the number of nodes in the stored `roots`, counted when the version is written. "Newest" is the highest `id`.
- Versions exist for schema version 1 only: a save over a stored row of another schema version stores no version.
- `PUT /api/maps/{id}` keeps its request, answers and status order. A failure to store the version fails the save: the transaction rolls back and the route answers 500 as for any store failure.
- Alternative rejected: snapshot the incoming content. The stored content is what a later save destroys; the incoming content is still the live map.

### D8. Version routes and the 版本历史 dialog

**Routes.** Both check the session first (401 `unauthenticated`), then for the POST the JSON content type (415), then ownership of the map (404 `not-found`). The POST then checks the map's stored schema version (409) and, last, the version id (404). A store failure answers 500 `internal`.

- `GET /api/maps/{id}/versions` → 200 `{ "versions": [{ "id": "<decimal string>", "createdAt": "<ISO>", "nodeCount": <integer> }] }`, newest first, at most 20.
- `POST /api/maps/{id}/versions/{versionId}/restore` with body `{}` → 200 with the body of `GET /api/maps/{id}`. The body is not inspected. A map whose stored schema version is not 1 answers what `GET /api/maps/{id}` answers for it, 409 `unsupported-schema-version` with `found`; this is checked after the map is found and before the version id is looked at, so such a map answers 409 whatever the version id. A `versionId` that is not a decimal string, is out of range, or names no version of that map, answers 404 `not-found`. In one transaction it locks the map row, stores the current `roots` as a version whatever the 10-minute rule says and whether or not they equal the chosen version, replaces the map's `roots` with the version's, sets the map's `updatedAt` to the server's time, and applies the retention. The version being restored is read before the retention runs.
- Both are added to `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory of `constraints.yaml`. The restore's 409 uses the `UnsupportedSchemaVersion` schema that `GET /api/maps/{id}` already publishes.
- The browser sends the restore through the same in-session operation queue and account binding as the map repository's requests.

**Dialog.**

- A button 版本 in the header slot, after 导出. It opens a modal dialog titled 版本历史, built on the shared dialog and closed the ways that dialog closes, except while a restore is in flight (below). 版本 is disabled while any AI session runs, at every width.
- The dialog reads the list each time it opens. While reading it shows the shared loading presentation with `正在读取版本…`. A failed read, a 401 included, shows `读取版本失败` and a 重试 button.
- Each row: `<time> · <n> 个节点` and a 恢复 button whose accessible name is `恢复 <time> 的版本`. The time uses `formatTimestamp`.
- No versions: `还没有历史版本。保存修改后，系统大约每 10 分钟留一个版本，最多保留 20 个。`
- 恢复 opens the shared confirmation: `恢复到 <time> 的版本吗？当前内容会先存为一个版本。` with 恢复 and 取消.
- **Restore sequence.** On 恢复 the editor first flushes a pending save and waits for it. If that save fails, nothing is restored and the save failure shows as usual; the dialog stays open, except that a save answered 401 closes it like a restore answered 401. Then it posts the restore. On success the editor replaces its document with the answer, clears the undo and redo history and the selection, shows the save status 已保存 without sending a save, closes the dialog and raises the `info` notice `已恢复到 <time> 的版本`. The map link, the title and the chat history are unchanged.
- **Restore in flight.** From the confirmation until the restore settles (the flush failed, or the restore was answered or failed), the dialog shows `正在恢复…`, every 恢复 is disabled and the dialog cannot be closed: its close control is disabled, and Escape and a press outside do nothing. The dialog is modal, so 导出, 版本, 对话, tree edits and every AI entry are out of reach for that time; the store ignores a second restore, and while one is in flight it refuses every action that changes the map, starts an AI session or clears the chat, as it refuses a tree edit during an AI session: a change made then would reach the server after the restore and undo it there. Once it settles the outcome is the one this section gives: closed after a 200 or a 401, open and usable again after any other failure.
  - Why hold the dialog: a restore answered after the dialog closed would replace the document under an edit or an AI session the user had started meanwhile.
  - Alternative rejected: let the dialog close and drop the late answer. The server has restored by then, so the editor would keep showing the old content and its next save would overwrite the restored map.
- A failed restore changes nothing in the editor, keeps the dialog open and shows `恢复失败，请重试` as an alert above the list, until the next 恢复 or the dialog closes. A 401 closes the dialog and shows the session-expiry notice of `account-auth` instead, so its 重新登录 link can be reached.
- Restore sets `updatedAt` on the server; it is the one write that does not go through the editor's save.
- **Restore is a document replacement, not a tree edit.** On the server it replaces the stored document, as a save does; in the editor it replaces the open document the way opening a map does, outside the reducer and the undo history. It therefore applies no TreeOp, and decision 0003 (tree state changes only through TreeOps) is not amended: that rule governs edits to an open document. The editor uses the store's existing document-load path, with one difference: the chat state of the open map is kept.
- `CONTEXT.md` Core Invariants name restore beside opening a map: the sentence on tree state says a restore replaces the document without a TreeOp, and the sentence on map metadata says `updatedAt` is also set by the server on a restore.

### D9. Chat history pages

- A page is 50 turns together with the summary dividers that lie among them, in ascending order.
- `GET /api/maps/{id}/chat` answers `{ "entries": [...], "hasMore": <boolean> }` with the newest page. `?before=<entry id>` answers the page just older than that entry. `hasMore` is true when an older turn exists. A `before` that is empty or not a decimal string answers 400 `invalid-cursor`, checked after the session and before the map; a decimal string of any length that names no entry simply bounds the page.
- **Page boundary.** A page is the newest 50 turns below the bound, plus every divider below the bound that is newer than the next older turn, or every such divider when no older turn exists. Reading page after page returns each entry once.
- The panel reads the newest page once per map visit, when it first opens, as it reads the whole history today. While `hasMore` is true, a 加载更早 button sits above the oldest entry. Activating it loads the next older page and puts it above the list; the entry the user was reading stays where it was on screen. During the read the button reads `正在加载…` and is disabled.
- 加载更早 is disabled while a chat turn is pending and while the history is being cleared.
- 加载更早 stays usable while a Generate, Grow or Import session runs.
- A failed older-page read shows `读取更早的对话失败，请重试` inside the panel above the message input and leaves the button enabled. The text has no dismiss control and goes on the next 加载更早, when the panel closes, and after a successful 清空对话. It is not one of the chat failure notices. A 401 shows the session-expiry notice instead.
- An older page that arrives after the panel closed, the history was cleared or another map opened is dropped.
- Once the newest page is read, reopening the panel sends no request and keeps every entry already loaded. After a failed first read, reopening reads again, as today.
- The clear route, 清空对话 and the model-side history are unchanged; a read after a clear answers `{ "entries": [], "hasMore": false }`.

### D10. Passwords and the admin

**Password rule.** A password set by registration or by a password change is 6–256 UTF-16 code units. Sign-in keeps accepting 1–256, so accounts with a shorter password still sign in. An admin reset is unaffected: it generates the password.

- `POST /api/auth/register` answers 400 `invalid-input` for a password shorter than 6.
- The registration form gains a 确认密码 field. Before sending, it shows `密码至少 6 位` beside 密码 for a short password, else `两次输入的密码不一致` beside 确认密码 for a mismatch. The confirmation is not sent.

**Change own password.**

- `POST /api/auth/password` with `{ "currentPassword": string, "newPassword": string }`. Check order: session (401 `unauthenticated`), JSON content type (415), the byte bound of the other authentication bodies (413 `too-large`), shape and the 6–256 rule on `newPassword` (400 `invalid-input`), the current password (403 `invalid-credentials`), then 204. `currentPassword` has no length rule. A new password equal to the current one is accepted. The browser sends the session binding as the provider form's requests do.
- On success one transaction replaces the password hash and deletes every other session of the account; the requesting session stays. The hash is replaced only if it is still the one the current password was verified against; otherwise the answer is 403 `invalid-credentials`.
- 403, not 401: the client treats 401 as an expired session.
- The settings page gains a section 修改密码 below the provider form: 当前密码, 新密码, and the button 修改密码. Messages: `密码至少 6 位` beside 新密码 before sending; `当前密码不正确` beside 当前密码 for 403; the provider form's session-expiry message for 401; `修改失败，请重试` under the section for any other failure; `密码已修改，其它设备已退出登录` under the section on success, which also empties both fields. A failure keeps them. Each submit shows only its own message.
- The route is added to `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory of `constraints.yaml`.
- The section is not part of the provider form: the form's disabled state leaves it usable.

**Admin.**

- `ADMIN_USERNAME` is an optional environment key (`emptyAsUnset`, 1–64 characters). An account becomes admin on registration only when its username equals `ADMIN_USERNAME` exactly and no admin exists. Unset, nobody becomes admin on registration. An admin already in the database stays admin, whatever the key says.
- The advisory lock and the `users_single_admin` index stay.
- The Playwright verification server sets `ADMIN_USERNAME` to `e2e-admin`, the admin its setup registers. The smoke run asserts no admin and needs no key. `e2e/global-setup.ts` keeps asserting that its first account is admin. `.env.example` documents the key.
- When the named account was registered before the key was set, the owner promotes it with one SQL statement as the migration role; `docs/engineering/database.md` gives it.

### D11. AI signals

**Truncation.**

- The Generate and Import assemblers and the Grow assembler record that a cap dropped at least one node: a depth, per-parent or total bound, or Grow's child cap. Stopping early because the skeleton is complete, the model-turn limit, and Grow calls ignored after the first are not truncation. The flag is the assembler's, not a provider event; a retried request reports the attempt that completed.
- The `done` event of Generate, Grow and Import becomes `{ "truncated": <boolean> }`, always present. Chat's `done` is unchanged. `schemas/openapi.yaml` and its snapshot follow.
- When a session ends with `done` and `truncated` is true, the editor raises the `info` notice `AI 输出超出上限，超出的部分未加入导图`. A session that ends in an error raises only its failure notice. A stopped session raises none.
- Condense's notice `精简完成：没有可精简的内容` wins when both would apply.
- The mock provider gains one deterministic Generate script that exceeds the per-parent bound, selected by the reserved topic `mock:over-cap` the way its scripted failures are selected. Grow and Import have no such script; their flag is proven by unit tests.

**AI configured or not.**

- `GET /api/ai/status` → 200 `{ "available": <boolean> }` for a signed-in user, 401 `unauthenticated` otherwise, with the session-binding rule of every other route. `available` is false exactly when resolving the user's provider answers `ai-unavailable`: no user configuration and no platform provider. The route calls no provider.
- A user configuration that cannot be read (`provider-settings-unavailable`) answers `available: true`; the first AI request reports it as today.
- The editor asks once when it opens a map and sets `aiUnavailable` from the answer. The editor does not wait for the answer to render; the unavailable state shows from the moment a negative answer arrives. A positive answer does not clear a flag an AI request already set. A failed request of any kind, a 401 included, changes nothing, raises nothing and is not retried; the first AI request decides, as today. A negative answer raises no notice.
- Every surface that reads `aiUnavailable` (topic form, chat panel, menu, Grow shortcut) therefore shows its `AI 未配置` state from the start.
- The route is added to `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory of `constraints.yaml`.

### D12. Decisions recorded without code

Four decision records, proposed by the first task and implemented by the last:

1. **Export.** The four formats, the content rules of D2–D5, the hand-written SVG, and the amendment to TECH §2 (`html-to-image` is not used). Confirms decision 0004's default for floating roots.
2. **Version history.** D7 and D8, including that a restore is a document replacement outside the TreeOp stream and stamps `updatedAt` on the server (decision 0003 is cited, not amended).
3. **Accounts before the release.** Self-service password change, the 6-character rule, `ADMIN_USERNAME` (amends decision 0023's first-admin rule), and three items closed as not built: OAuth and email login (revive when users ask for third-party login or manual recovery becomes a burden), a registration switch (revive on abuse), concurrent-edit protection (revive on the first report of overwritten edits). It also records the reassessment decision 0023 asked for: an administrator who forgets the password still has no recovery inside the product and the README keeps that limitation; revive when an administrator is locked out.
4. **Chat history paging and AI signals.** D9 and D11. Decision 0055 deferred three things in one item, and the record closes each: paging is built; a retention cap on chat history is not built (revive when a map's history is slow to load or the table's size becomes a burden); locking for chat from two tabs is not built and falls under concurrent-edit protection in record 3 (revive on the first reported conflict).

### D13. Shortcuts

| Keys        | Action                               | Works when                                                                                      |
| ----------- | ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Ctrl/Cmd+/  | Open or close the chat panel         | Focus is on the canvas, in the editor header, or anywhere in the chat panel including its input |
| Ctrl/Cmd+.  | Collapse or expand the selected node | Focus is on the canvas, exactly one node is selected and it has children                        |
| Shift+Enter | Edit the selected node's note        | Focus is on the canvas and exactly one node is selected                                         |

- All three are inert during text composition, while a menu or a modal dialog is open, and while a title is edited inline. A narrow-width drawer is not a modal dialog for this rule. Ctrl/Cmd+/ is also inert in the note text area and the topic form.
- Ctrl/Cmd+. and Shift+Enter are inert while tree editing is locked by an AI session. Ctrl/Cmd+/ works during a session, as the 对话 button does: it is not a tree-editing shortcut.
- Ctrl/Cmd+/ matches the `/` key with Ctrl or Cmd and without Alt, whatever Shift is, so layouts that type `/` with Shift work. It activates the 对话 button when the panel is closed and the 关闭对话 control when it is open, at every width, and counts as that control wherever a requirement lists the controls that open or close the panel. Closing puts the focus on the canvas.
- Ctrl/Cmd+. does what the collapse control does (UI-D8): one `update_node`, one undo step, inert while tree editing is locked.
- Shift+Enter activates the menu item 编辑备注, at every width, and counts as that item wherever a requirement lists what opens the note.
- The menu registry shows `Ctrl/Cmd+.` on the collapse item and `Shift+Enter` on 编辑备注.
- The existing canvas keys and the chat input's own keys are unchanged; Shift+Enter in the chat input opens no note.
- A hint is not part of an item's accessible name.

### D14. Empty states

- **Library with no maps.** The heading `还没有导图`, the sentence `输入一个主题，AI 会生成一张导图骨架；也可以从空白导图开始手动编辑。`, and the page's one 新建导图 button in the shared button's primary variant.
- **Empty canvas.** Beside the topic form, while the map is empty: the heading `开始方式` and the list `输入主题，AI 生成导图骨架`, `粘贴文本，AI 提炼成导图`, `按 Tab 给根节点添加子节点，手动搭建`. When AI is not configured the two AI lines are absent and a link 去模型设置 to the settings page follows the remaining line; the topic form's own `AI 未配置` is the only such text. The guide leaves with the topic form.
- **Chat panel with no history.** When the newest page is loaded and empty and no turn is pending: `可以这样问：` and three buttons, `总结这张导图的要点`, `这张导图还缺哪些方面？`, `把选中的节点展开成三个子节点`. A button replaces the message input's text with its own and focuses it; it does not send. The buttons are disabled whenever the input is. The guide is absent when AI is not configured and goes once an entry exists.

### D15. Ownership

| Concern                                                                     | Home                                                                                            |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Serialisers, wrapping, node sizes, file names, PNG scale                    | `src/contexts/export/domain/`                                                                   |
| Map → export read model, expanded layout, re-exported node geometry         | `src/contexts/export/acl/map.ts`                                                                |
| Node geometry values (maximum width, padding, minimums)                     | `src/contexts/map/application/layout`, their one home                                           |
| Measurement, palette read, rasterising, download, composing an image export | `src/components/` (the export adapter)                                                          |
| Version table, snapshot, retention, paged chat read                         | `db/migrations/`, `src/contexts/account/infrastructure/`                                        |
| Password change, admin rule                                                 | `src/contexts/account/application/` and its ports                                               |
| Version and chat-page ports, editor state                                   | `src/contexts/map/domain/` (ports), `…/application/editor-store/`                               |
| Truncation flag                                                             | `src/contexts/ai/application/` assemblers, where they live today; the route writes it to `done` |
| Routes                                                                      | `src/app/api/**`, `schemas/openapi.yaml`, `smoke/api.hurl`                                      |
| Shortcut hints                                                              | `src/contexts/map/application/menu/menu.ts`                                                     |

### D15a. Existing statements this change makes false

- `map-library` "Published canvas limitations": README no longer lists "no export" and "no password change", and the entry "no AI", false since M3, becomes "AI is optional". Modified by this change.
- `account-auth` "First account becomes the single admin": its name and both its scenarios state the old rule, and a modified requirement cannot drop a scenario. This change removes the requirement and adds "The administrator is the account named by ADMIN_USERNAME" in its place.
- `map-persistence` "Saves stamp updatedAt": restore stamps it on the server. Modified by this change.
- `chat-history` "History clear route": one scenario pins the read answer after a clear, which gains `hasMore`. Modified by this change.
- The session-lock requirements of `topic-generation`, `node-grow`, `text-import` and `chat-panel` say shortcuts do nothing during a session; they mean tree-editing shortcuts. All four are modified by this change to say so.
- Lines a delta cannot change are edited by the closing task after the archive: the Purpose line of `account-auth` (first account is admin), and the sentence "There is no other way to change a password" in `account-admin` "Admin password reset", which `m6-ui-foundation` modifies.
- Statements in PRD, TECH, `CONTEXT.md`, `AGENTS.md`, `docs/engineering/database.md` and the README that a task makes false are edited by that task, and its verify clause names the line (`tasks.md`). The closing task edits only the milestone wording: PRD §8, and TECH §2 and §9.

### D16. Tests

- **Unit, node:** serialisers with a fixed-width `measure` and a test palette (byte-stable snapshots for Markdown, OPML and SVG; OPML parsed as XML); wrapping; file names; the PNG scale formula; assemblers' truncation flag; the password and admin rules.
- **Unit, jsdom:** the 导出 menu, the 版本历史 dialog, 加载更早, the forms, the guides, the shortcuts and where they are inert.
- **Integration, real Postgres:** the migration (schema, policy, grants, cascade), the snapshot rule with a controlled clock, retention, restore, the paged read, the password change and its session deletion, the admin rule.
- **Contract and smoke:** every new or changed route in the OpenAPI snapshot and `smoke/api.hurl`.
- **e2e, mock provider:** each export downloads a file whose content passes a structural check (PNG signature and size; SVG without `foreignObject` and with one text per node; Markdown and OPML against the map); a version appears after a save and restores; 加载更早; password change ends another session; the truncation notice; `AI 未配置` before any AI request; the three shortcuts.
- **Owner, once:** the Markdown file opened in Obsidian and the OPML file imported into XMind, for a map whose titles and notes hold the characters and line shapes D2 escapes, a web address and a mail address among them, recorded in the Epic before the change archives.

## Sketch seams under test

- `toMarkdown(tree)`, `toOpml(tree, title)`, `toSvg(tree, layout, measure, palette)`: pure, in `export/domain/`. `layout` is the export-owned layout the ACL returns: positions and sizes keyed by node id.
- `wrapTitle(text, measure, maxWidth)`, the node sizes of a tree for a `measure` and the geometry values, and `exportFileName(title, ext)`: pure.
- `pngScale(width, height)`: pure.
- `export/acl/map.ts`: `MindMap` in, export read model out; `MindMap` and a size per node id in, expanded layout out; the geometry constants.
- The export adapter composes an image export: read model, sizes, layout, SVG.
- `MapRepository.put` (snapshot and retention inside the transaction), a versions port with `list(mapId)` and `restore(mapId, versionId)`.
- `ChatHistory.list(mapId, before?)` returning entries and `hasMore`.
- `changePassword(user, session, input, ports)` and a repository method that swaps the hash and deletes the other sessions.
- `register` with the admin name injected.
- The assemblers' `truncated` flag and the `done` frame.
- `GET /api/ai/status` over the provider resolution.
- An editor-level key handler for Ctrl/Cmd+/, and two more cases in the canvas key handlers.

## Not yet specified

- Whether the Markdown file imports cleanly into Obsidian and the OPML into XMind as written, and whether Obsidian shows the backslash-escaped `==`, `$`, `%%` and `^`, and an escaped web address, as text without a backslash. The owner's check decides; a fix found there amends D2 before the change archives.

## Risks / Trade-offs

- **Export line breaks differ from the canvas.** A title can wrap at another character in the image than on screen. → Accepted; the image is a document, not a screenshot.
- **SVG fonts.** See D4. → Stated in README; PNG is the faithful format.
- **PNG size on desktop.** The area bound caps every PNG at 16 777 216 pixels, so a map larger than 2 048 × 2 048 px exports below scale 2 on a desktop browser that could draw more. → Accepted for one formula and one result on every device; the SVG has no such bound.
- **Escaped Markdown source.** The raw `.md` shows a backslash before many punctuation characters. → Accepted; the file is written to be rendered, and a rendered view shows the text as typed.
- **Addresses in Markdown are text.** A web address in a title or a note is not a link in the rendered file. → Accepted; it shows as typed and can be copied. Writing links is for when a user asks.
- **A version of an almost empty map.** The first changed save after creation stores the empty map as a version. → Accepted; it costs one of 20 slots and ages out.
- **Save cost.** `put` gains a row lock, a `jsonb` comparison and at most one insert and one delete. → One round trip more inside a transaction that already exists; the 10-minute rule bounds the writes.
- **Version size.** A version is up to the map's size (1 MiB), 20 per map. → Bounded by retention; no quota in v1.
- **Restore races another tab.** Restore locks the map row, so it is atomic against a concurrent save, but the other tab then overwrites the restored content with its own. → The documented concurrent-edit limitation (D12); the overwritten content is itself a version only under the 10-minute rule.
- **Password oracle.** A session holder can test current-password guesses without a limit. → Same exposure as sign-in, which has no throttling (`m6-intranet-release` records that decision).
- **`ADMIN_USERNAME` on existing setups.** A local or test database that relied on "first registrant is admin" gets no admin until the key is set. → The Playwright verification server sets it; `.env.example` and `database.md` say so.
- **`done` contract.** Clients of the three AI routes see a new required field. → The only client ships with the server.

## Migration Plan

1. The four proposed decision records land first.
2. Groups are independent of each other except where "Ordering" in `tasks.md` says otherwise; each task depends on the `m6-ui-foundation` issue that rebuilds the surface it touches.
3. Migration `0007` is forward-only and additive; rollback is dropping the table, which loses only versions.
4. The owner's interop check precedes the last task.
5. The last task implements the records, edits the milestone wording, checks the docs the earlier tasks edited and archives the change, after `m6-ui-foundation` has archived.

## Open Questions

None.
