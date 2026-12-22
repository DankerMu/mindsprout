# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D15:

- Serialisers, wrapping, node sizes and file names live in `src/contexts/export/domain/` and import nothing outside it, `acl/` included. `src/contexts/export/acl/map.ts` is the only file of the export context that imports the map context: it holds the read-model conversion, the expanded layout and the re-exported node geometry constants.
- Measurement, the palette read, rasterising, the download and the composition of an image export (read model, sizes, layout, SVG) live in the export adapter under `src/components/`.
- Ports the editor uses live in `src/contexts/map/domain/`; editor state lives in `src/contexts/map/application/editor-store/`; browser adapters live in `src/contexts/map/infrastructure/persistence/`.
- Version storage, the paged chat read, the password change and the admin rule live in `src/contexts/account/`; the truncation flag lives in `src/contexts/ai/`.

**Built on `m6-ui-foundation`.** A task that touches a surface that change rebuilds names the issue it waits for (Epic #659). It uses that change's shared components, tokens, notice levels and layouts; it adds no CSS Module and no colour literal.

**Critical Paths.** These tasks touch a Critical Path of `AGENTS.md` and need the full cross-review with the evidence that table names:

- `db/migrations/` and `src/contexts/account/`: 7.1, 7.2, 7.3, 8.1a, 8.1b (it removes the store query's unpaged call), 9.1, 9.3, 9.4.
- `src/app/api/` and `src/app/server/`: 6.3, 6.5, 7.4, 8.1b, 9.5. Each updates `schemas/openapi.yaml`, its snapshot and `smoke/api.hurl` in the same pull request.
- `constraints.yaml`: 6.5, 7.4 and 9.5 each add their new route to its key-route inventory, flag the edit in the pull request and attach `pnpm test:guardrails` evidence.
- `src/contexts/ai/infrastructure/providers/`: 6.2 (the mock only; no paid key).

No task uses a paid key, changes a gate's threshold, or adds a dependency.

**Tests and docs.**

- TDD is required, and coverage is at least 90% per file. Every new `src/**` file ships its paired test.
- New behaviour a user can see names its new Playwright mock scenarios in its verify (e2e) clause.
- Each task lands the docs that its own work makes stale. Its verify clause names those doc lines, by file, section and present wording, because line numbers move. 10.2 edits only the milestone wording and checks what the earlier tasks left.
- The README's `## Known Limitations` has no single owning task: 2.4b, 3.4, 3.5, 4.3, 6.6 and 9.6 each edit their own entry.
- A task with a user-visible change adds one changeset.

**Diff size.** Every task is planned to fit the 400-line limit.

**Verification tiers.**

| Tier        | What it is                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------- |
| unit        | Vitest in node or jsdom; the per-file coverage gate.                                           |
| integration | `pnpm test:integration` against a real Postgres.                                               |
| contract    | `pnpm test:contract` (the OpenAPI snapshot) and `pnpm smoke` (hurl).                           |
| e2e         | `pnpm e2e` or `pnpm verify-ui "<title>"` (Playwright, own server and database, mock provider). |
| evidence    | A screenshot in `.run/ui-evidence/` of the task's surface in the light and the dark theme.     |

Every surface task verifies with unit, e2e and evidence, and reports zero console errors.

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. A task's verify clause covers every scenario of the requirements mapped to it; where a requirement has several tasks, each task covers the scenarios of its own part. 1.1 and 10.1 have no row: 1.1 is documentation and 10.1 is the owner's check. Four scenarios have no automated tier and their task says so: `map-export` "No export route" (its `src/app/api/` half) and "No colour literal in code" are review-only; `map-export` "A serialiser imports the map context" and `account-auth` "Playwright setup fails without its administrator" are each one run recorded in the pull request. The requirement this change removes, `account-auth` "First account becomes the single admin", has no row; the requirement that replaces it does.

**Ordering.** Every edge below is a real dependency. `#n` is an issue of `m6-ui-foundation`.

1. No prerequisites inside this change: 1.1. Every other task needs 1.1.
2. Export, text: 2.2 and 2.3 need 2.1. 2.4a has no further prerequisite. 2.4b needs 2.2, 2.3, 2.4a, #670, #678, #680, #700 and #702. #700 brings the overflow menu, and #702 its 备注 entry, which the entry order of 2.4b names.
3. Export, images: 3.1 needs #661 and #685. 3.2 needs 2.1 and #684. 3.3 needs 3.2. 3.4 needs 2.4b, 3.1 and 3.3. 3.5 needs 3.4.
4. Shortcuts: 4.1 needs #686 and #691. 4.2 needs #691, #693 and #702. 4.3 needs #695, #701 and #702.
5. Empty states: 5.1 needs #675. 5.2 needs #682 and 6.6. 5.3 needs 5.1, 5.2, 6.6 and 8.3.
6. AI signals: 6.3 needs 6.1. 6.4 needs 6.2, 6.3 and #680. 6.6 needs 6.5 and #692.
7. Versions: 7.2 needs 7.1. 7.3 needs 7.2. 7.4 needs 7.3. 7.5 needs 7.4, #677 and #680. 7.6a needs 7.5, 2.4b, #664, #678 and #694. 7.6b needs 7.6a and #672.
8. Chat pages: 8.1b needs 8.1a. 8.2 needs 8.1b. 8.3 needs 8.2, #695 and #696.
9. Account: 9.2 needs 9.1 and #669. 9.4 needs 9.1. 9.5 needs 9.4. 9.6 needs 9.5 and #672.
10. Close: 10.1 needs 2.4b. 10.2 needs every other task and #705.

## 1. Decisions

- [x] 1.1 Add the four proposed decision records (design D12).
  - Under `decisions/proposed/`, with the next free numbers: export; version history; accounts before the release (amends decision 0023); chat history paging and AI signals (closes the item decision 0055 deferred).
  - The accounts record also states the outcome of the reassessment decision 0023 asked for: a forgotten administrator password stays a limitation, with its revive condition. The chat record closes all three parts of decision 0055's deferred item: paging built, a retention cap not built, two-tab chat locking not built, each with its revive condition (design D12).
  - The version history record states that a restore is a document replacement outside the TreeOp stream with a server-stamped `updatedAt`, and cites decision 0003 without amending it.
  - Each record states what it supersedes or amends, and the revive condition of every item recorded as not built.
  - PRD §5 "v1 做", the 账号 line: the clause `邮箱 / GitHub / Google 登录推迟到对外发布前评估` becomes "not in v1", citing the accounts record. The record closes that evaluation, so this task makes the clause false.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass; the 账号 line of PRD §5 no longer says the evaluation is pending.

Suggested fixture level: none - four records and one PRD clause, checked by two gates.
Minimal mergeable slice: atomic - the records are cross-referenced and land together.

## 2. Export: text formats

- [ ] 2.1 Add the export read model and its door to the map context (design D1).
  - `src/contexts/export/domain/`: the read model, one tree of `{ id, title, note, color, children }` per root. `id` is the map's node id as a plain string.
  - `src/contexts/export/acl/map.ts`: turns a `MindMap` into the read model with every node, collapsed or not, the primary tree first and floating roots in `roots` order. The expanded layout and the geometry constants join this file in 3.2.
  - The `.gitkeep` of a directory goes when its first file arrives.
  - `CONTEXT.md`, the export row of the context table: "Owns" (`PNG/SVG/Markdown/OPML serialisers`) and "Integration boundary" (`pure functions over a MindMap snapshot`) state that the context owns the Markdown, OPML and SVG serialisers over its own read model, that `acl/map.ts` is its door to the map context, and that the PNG is rasterised from the SVG by the export adapter in `src/components/`.
  - Verify (unit): order, ids, notes, colours and collapsed subtrees survive the conversion; each node carries the id of its map node; neither `collapsed` nor a position is carried, a floating root's included; `pnpm boundaries` passes with `acl/map.ts` the only file of the export context, tests aside, that imports the map context.
  - Verify (unit): a probe import of `src/contexts/map/` from a file under `src/contexts/export/domain/` fails `pnpm boundaries` with `no-cross-context-export`; one run recorded in the pull request, the probe not committed.
  - Verify: the export row of `CONTEXT.md` reads as above; `pnpm docs:check` passes.
- [ ] 2.2 Serialise Markdown (design D2).
  - Headings for roots, a nested list for the rest, notes as paragraphs, the escaping rule, an empty title, a line break in a title, LF and one trailing newline. Colours leave no trace.
  - Verify (unit): in the node environment, without a DOM:
    - the reading-plan map of `map-export` "Text formats carry every node in tree order", byte for byte;
    - each scenario of `map-export` "Markdown output" as its own case, among them a single root, a root note of two lines, a noted item with children, a note on the last item before a floating root and on the last item of the file, escaped note lines, a blank line in an item's and in a root's note, CR LF and a lone CR, an empty note, an empty title, `&lt;`, the leading markers and the same characters elsewhere;
    - the escaping rule's later cases, each as its own case: `~~删除~~`, `==高亮==`, `$5 到 $10`, `%%隐藏%%`, `a | b` and `见 ^abc` in a title; a note line `~~~`, a note line `===` under a text line, and the note lines `a | b` and `--- | ---`; a note line and a title with leading spaces and with a leading tab; a title of only spaces; a note of only blank lines;
    - addresses, each as its own case: the colon of `C:\目录`; the web addresses `https://www.example.com/a_b?x=1&y=%20`, `见 (www.example.com)` and `WWW.EXAMPLE.COM` in a title and `参考 https://a.com/?x=1` in a note line; the mail addresses `me@example.com` and `a_b@example.com`;
    - the two scenarios that name a CommonMark parser are proven here by their exact bytes; their parser half is in 2.4b, because a test under `domain/` may not import React;
    - a collapsed subtree is written, floating roots follow the primary tree in `roots` order, and a colour changes no byte;
    - no byte order mark, no carriage return, exactly one trailing line feed, and the same bytes on a second run.
- [ ] 2.3 Serialise OPML (design D2).
  - OPML 2.0 with `_note`, the escapes, `&#10;`, forbidden characters dropped, no date. Colours leave no trace.
  - Verify (unit): in the node environment, without a DOM:
    - the reading-plan map byte for byte; read by an XML parser it gives the head title, the `text` values in document order and the `_note` of `《活着》`;
    - each scenario of `map-export` "OPML output" as its own case: the escaped map title, `&#10;` and `&#9;` in a title, CR LF and a lone CR in a note, an empty note, leaf and parent outlines, forbidden characters dropped, no date in the head;
    - a collapsed subtree is written, floating roots follow the primary tree in `roots` order, and a colour changes no byte;
    - no byte order mark, no carriage return, exactly one trailing line feed, and the same bytes on a second run.
- [ ] 2.4a Name the export file (design D6).
  - `exportFileName(title, ext)` in the export domain: the replaced characters, the cut to 100 code points, the `mindsprout` fallback. Pure; 2.4b, 3.4 and 3.5 call it.
  - Verify (unit): every scenario of `map-export` "Export files have fixed names and types" for the name: the reserved characters, a tab, U+007F, U+0085 and U+009F, the kept neighbours (a space, `~`, U+00A0), 120 letters, 120 characters outside the Basic Multilingual Plane cut by code points, a replaced character inside the cut, the empty title and `???`; each of the four extensions follows the name whole.
- [ ] 2.4b Add the 导出 menu with Markdown and OPML, at every width (design D6).
  - A download helper in `src/components/` (a `Blob` and an `<a download>`) with the types of design D6.
  - At 640 px and above: the 导出 menu button in the header slot, with the items `Markdown` and `OPML`. Below 640 px: no header button; 导出 is the last entry of the overflow menu, after every entry #700 and #702 put there, and opens the same items as a submenu. 3.4 and 3.5 add their item to this one item list, so both widths gain it at once.
  - Disabled while any AI session runs, the header button and the overflow entry alike; exports the in-memory map, saved or not. A failure raises `导出失败，请重试` at level `error` and downloads nothing.
  - README Known Limitations, the entry `无导出` ("暂不支持 PNG、SVG、Markdown 或 OPML 导出"): it now says that Markdown and OPML export exist and that PNG and SVG export do not yet. 3.4 and 3.5 finish it.
  - Verify (unit, jsdom):
    - the two items; the button's place after the AI status place and before 对话 and the session menu;
    - below 640 px the header row holds no 导出 button; the overflow menu's last entry is 导出, after 对话, 备注, 模型设置, the theme switch and 退出登录, and for the administrator after 管理后台 too; its submenu holds the same two items;
    - disabled during each session kind and enabled once it ends, at both widths; the disabled overflow entry opens no submenu;
    - the failure notice with `data-level="error"` and no download; nothing shown on success;
    - an export dispatches no TreeOp and leaves the undo history as it was;
    - the downloaded `Blob` has the type of its format and is UTF-8 without a byte order mark;
    - the Markdown of a map whose root note holds the line `~~~`, and of one whose root note ends with the line `===`, rendered by the product's own CommonMark renderer (`src/components/Markdown.tsx`): the first shows the node after the note as a list item and no code block, the second one heading, the root's, and the note as a paragraph. The Markdown of a map with a node titled `https://www.example.com/a_b?x=1&y=%20`, rendered the same way, shows that title as typed, without a backslash. No dependency is added for this.
  - Verify (e2e): each item downloads `<title>.md` or `<title>.opml` with the expected type whose content matches the map, including a rename exported while the save status reads 保存中…; an export sends no request; a library row has no control named 导出; at 390 px the header stays one row without 导出, and 导出 then `OPML` in the overflow menu downloads `<title>.opml`; evidence at 1280 px and at 390 px.
  - Verify (contract): `pnpm test:contract` passes with the snapshot unchanged, so `schemas/openapi.yaml` gains no export route. That the pull request adds no file under `src/app/api/` is review-only.
  - Verify: the README entry names Markdown and OPML as supported and PNG and SVG as not yet supported; `pnpm docs:check` passes.

Suggested fixture level: compact - pure functions with snapshots and one header control.
Minimal mergeable slice: 2.1 - the read model and its conversion merge alone; 2.2, 2.3 and 2.4a follow in any order and 2.4b puts them in front of the user.

## 3. Export: images

- [ ] 3.1 Add the export palette variables (design D4).
  - `src/app/globals.css`: `--export-background`, `--export-foreground`, `--export-border`, `--export-edge` and six `--export-node-<colour>`, hex, on `:root`, overridden by no theme. The light theme's six node tokens refer to the `--export-node-*` variables.
  - Verify (unit): a test over the stylesheet finds the ten variables as hex on `:root` and nowhere else, `--export-background` as white, no rule of the dark theme setting any of them, and each light node token as a reference with no colour value of its own.
  - Verify (e2e): the swatch-matches-node scenario of `canvas-editing` passes in both themes; evidence.
- [ ] 3.2 Wrap titles and lay out the image (design D1, D3).
  - Domain, pure: `wrapTitle(text, measure, maxWidth)` breaks between words, between characters where there are no spaces, and inside a word wider than the line; an empty title has no line. The node sizes of a read-model tree, keyed by node id, from the wrapped lines and the geometry values handed in. The image bounds: the bounding box of a layout plus the 24 px margin. None of them imports `acl/`.
  - Geometry, one home: `src/contexts/map/application/layout` exports its maximum node width (added by #684) and the horizontal padding, minimum width and minimum height it uses for its estimate, which are unexported constants of `layout-forest.ts` today. They are exported in place, not copied. `src/contexts/export/acl/map.ts` re-exports the four.
  - ACL: the expanded layout in `src/contexts/export/acl/map.ts`. Given a `MindMap` and a size per node id, it calls `layoutForest` with those sizes and with every node treated as expanded, and returns the export-owned layout: positions and sizes keyed by node id. It does not change the map and does not re-export `layoutForest`.
  - The composition of the four steps is the export adapter's and lands in 3.4; this task's tests call the domain functions and the ACL function themselves.
  - Verify (unit, fixed-width `measure`), domain:
    - each scenario of `map-export` "Image titles wrap at the canvas's node width limit": the wrap width is the maximum width less the padding as the ACL hands them over, 256 px today; a short title; six ten-letter words on three lines of 210 px, none starting or ending with a space; a line break as a space and as a wrap point; 30 characters without a space; a 60-letter word; a root measured at weight 600 beside its child at normal weight; an empty title with no line;
    - the size formula for one line, for two lines and at its minimum, for an empty title and for a 10 px one, with the padding and the minimums taken from the constants;
    - the bounding box plus 24 px on each side.
  - Verify (unit), ACL:
    - the layout holds a position and the given size under the id of every node, the descendants of a collapsed node included, and the map handed in still has that node collapsed;
    - a three-line node clears its next sibling and its child starts to its right;
    - a floating root stored 200 px further right moves its whole subtree 200 px; one stored inside the box of a primary-tree node is not moved;
    - the file's exports hold the conversion, the expanded layout and the four constants, and not `layoutForest`.
  - Verify: `pnpm boundaries` passes with no import of `acl/` from `src/contexts/export/domain/`; a search of `src/contexts/export/`, tests aside, finds neither `280` nor `256`; the layout module's own tests pass unchanged.
- [ ] 3.3 Serialise the SVG (design D4).
  - Background, edges, node boxes and wrapped text from a palette argument; one `<text>` per node, an empty title's without a `<tspan>`; roots at weight 600; text escaped; nothing else drawn.
  - An edge from (sx, sy) to (tx, ty) is one cubic curve with the control points (mx, sy) and (mx, ty), `mx = (sx + tx) / 2`, as design D4 fixes it.
  - Verify (unit, test palette): in the node environment, without a DOM:
    - a byte-stable snapshot; the element counts of `map-export` "Element counts"; one `<tspan>` per line; an empty title keeps its `<text>`, which holds no `<tspan>`;
    - a single node's declared size of 172 × 80 px and its 24 px offset; an edge from the middle of the parent's right side to the middle of the child's left side as one cubic curve: from (148, 40) to (208, 40) both control points are (178, 40), and from (148, 40) to (208, 116) they are (178, 40) and (178, 116);
    - the `<text>` of the primary root and of a floating root at weight 600 and a child's not; `A & B <C>` escaped and read back by an XML parser;
    - no `foreignObject`, `script`, `href`, `url(` or `var(`;
    - a coloured node takes its palette value and an uncoloured one the palette's background; the SVG holds the palette's values and no other colour;
    - a note, a collapse and a selection change no byte, and a collapsed map gives the bytes of the expanded one;
    - `grep html-to-image package.json` prints nothing.
- [ ] 3.4 Add `SVG 图片` to the 导出 menu (design D3, D4, D6).
  - The browser adapter: `measure` backed by a canvas 2D context set to the export font, and the palette read from the document's export variables.
  - The adapter composes the image export, the one place that does: the read model from the ACL, the node sizes from the domain with the ACL's geometry constants, the expanded layout from the ACL, the SVG from the domain.
  - README Known Limitations gains the SVG font limit, and the export entry 2.4b rewrote now names PNG as the only format not yet supported.
  - Verify (unit, jsdom): the adapter sets the export font on its canvas context and passes the palette and `measure` to the serialiser; it calls the four steps in order and hands the ACL's layout to the serialiser; the palette is read from the document when the export runs, so a changed `--export-node-red` is the value handed over; a failure raises the notice and downloads nothing; the item is in the header menu and in the overflow submenu.
  - Verify (e2e): the item downloads `<title>.svg` of type `image/svg+xml`; the file parses, holds one text per node of a map with a collapsed subtree and a floating root, and holds no `foreignObject`; it has the same bytes after the canvas was zoomed to 50% and panned away, and in the dark theme, where a `blue` node is filled with the value of `--export-node-blue` and the background with that of `--export-background`; evidence of the file opened in the browser.
  - Verify: the README entry states the three points of `map-export` "The SVG font limitation is published", and the export entry no longer names SVG as unsupported; `pnpm docs:check` passes. A search of the adapter, tests aside, finds neither `280` nor `256`. That no colour literal entered a `.ts` or `.tsx` file of the export context or the adapter, tests aside, is review-only.
- [ ] 3.5 Add `PNG 图片` to the 导出 menu (design D5, D6).
  - `pngScale(width, height)` with the side bound and the area bound of design D5, the rounded-down bitmap sides and the rasteriser: the SVG as an image on a canvas at that scale; no bitmap is a failed export. The menu's item order becomes `PNG 图片`, `SVG 图片`, `Markdown`, `OPML`, in the header menu and in the overflow submenu.
  - README Known Limitations: the export entry is removed, since all four formats now export. The SVG font entry of 3.4 stays.
  - Verify (unit): the scale and the bitmap sides of every size in `map-export` "The PNG is rasterised from the SVG at scale 2 within the canvas limits":
    - at scale 2: 1 000 × 600 gives 2 000 × 1 200, and 2 048 × 2 048 gives 4 096 × 4 096;
    - lowered by the area bound: 3 000 × 1 500 gives 5 792 × 2 896, 8 192 × 8 192 gives 4 096 × 4 096 at scale 0.5, 10 000 × 3 000 gives 7 478 × 2 243, and 30 000 × 30 000 gives 4 096 × 4 096;
    - lowered by the side bound: 20 000 × 1 000 gives 16 384 × 819, 1 000 × 20 000 gives 819 × 16 384, 8 193 × 100 gives 16 384 × 199 (not 200 high), and 100 000 × 4 gives 16 384 × 1;
    - for every size above, no side exceeds 16 384 px and no bitmap exceeds 16 777 216 pixels.
  - Verify (unit, jsdom): the menu holds exactly the four items in order, and so does the overflow submenu at 390 px; a rasteriser that yields no bitmap raises the notice and downloads nothing.
  - Verify (e2e): the item downloads `<title>.png` of type `image/png` with the PNG signature and twice the SVG's pixel size for a small map; the four exports one after another send no request; after a PNG export a collapsed node is still collapsed and the map and the undo history are unchanged; evidence.
  - Verify: the README's `## Known Limitations` has no entry stating that an export format is unsupported; `pnpm docs:check` passes.

Suggested fixture level: expanded - geometry, a serialiser and a browser adapter whose output is checked structurally.
Minimal mergeable slice: 3.1 - the palette variables merge alone with the canvas unchanged; 3.2 and 3.3 hold no browser code and follow; 3.4 and 3.5 each add one menu item.

## 4. Shortcuts

- [ ] 4.1 Toggle collapse with Ctrl/Cmd+. (design D13).
  - One more case in the canvas key handlers, doing what the collapse control does; the hint `Ctrl/Cmd+.` on the menu's collapse item.
  - PRD §5 "v1 做", the 画布 line: its bare `快捷键` gains `Ctrl/Cmd+.`（折叠/展开） as a named shortcut. 4.2 and 4.3 each add their own key to the same line, in whichever order they land.
  - Verify (unit, jsdom):
    - collapse and expand, each as one undo step with the selection unchanged;
    - inert with no selection, several nodes, a node without children, a locked tree, focus in the message input or in the note text area, an inline title edit, an open menu, an open dialog and during composition;
    - the hint shows on 折叠子节点 and on 展开子节点 and is part of neither accessible name; the menu keeps its ten items in their order.
  - Verify (e2e): the shortcut collapses and expands a node and the menu shows the hint; evidence of the open menu with the hint on its collapse item.
  - Verify: the 画布 line of PRD §5 names `Ctrl/Cmd+.`; `pnpm docs:check` passes.
- [ ] 4.2 Edit the note with Shift+Enter (design D13).
  - One more case in the canvas key handlers, activating 编辑备注 at every width; inert while tree editing is locked; the hint `Shift+Enter` on 编辑备注.
  - PRD §5 "v1 做", the 画布 line: `Shift+Enter`（编辑备注） joins the named shortcuts.
  - Verify (unit, jsdom):
    - focus lands in the note text area with the selection, the map and the undo history unchanged, no node created and no Grow request sent; a note typed after it is one undo step;
    - inert with no selection or several nodes and in every state 4.1 lists, at 1280 px and at 390 px;
    - Shift+Enter with the focus in the note text area or in the message input stays in that field, in the panel at 1280 px and in the drawer at 390 px;
    - Enter alone still creates a sibling and Ctrl/Cmd+Enter still starts 展开, neither focusing a note field;
    - the hint shows on 编辑备注 and is not part of its accessible name.
  - Verify (e2e): at desktop width the note text area is focused; at 390 px the note drawer opens with the focus in its note field; evidence of the open menu with the hint on 编辑备注 and of the note drawer at 390 px.
  - Verify: the 画布 line of PRD §5 names `Shift+Enter`; `pnpm docs:check` passes.
- [ ] 4.3 Toggle the chat panel with Ctrl/Cmd+/ (design D13).
  - An editor-level key handler: works with focus on the canvas, in the header and anywhere in the chat panel; matches `/` with Ctrl or Cmd, without Alt, with any Shift state; activates the 对话 button or the 关闭对话 control, below 640 px the overflow entry 对话 without opening the overflow menu; works during an AI session; closing puts the focus on the canvas.
  - Verify (unit, jsdom):
    - open and close from each place; Ctrl and Cmd each; a Shift+`/` layout; inert with Alt held and with no modifier;
    - inert in the note text area, in both modes of the topic form, during an inline title edit, under an open context menu, under the open overflow menu at 390 px, under the import dialog and the 清空对话 confirmation, and during composition on the canvas and in the message input;
    - works during a Chat and during a Grow session: the session keeps running, Stop stays visible and the tree changes only by streamed ops;
    - at 390 px: inert with the focus in the note drawer's field; from the header row it opens the chat drawer in the note drawer's place;
    - apart from this key, the message input's keys act as before.
  - PRD §5 "v1 做", the 画布 line: `Ctrl/Cmd+/`（开关对话面板） joins the named shortcuts. README Known Limitations, the 对话面板 entry: the clause `没有对话快捷键` goes; the rest of the entry stays.
  - Verify (e2e): the shortcut opens the panel from the canvas and closes it from the message input with the focus back on the canvas, at desktop width and at 390 px; evidence of the panel opened by the shortcut at 1280 px and of the chat drawer at 390 px.
  - Verify (e2e): `e2e/topic-generation.spec.ts`, `e2e/node-grow.spec.ts`, `e2e/text-import.spec.ts` and `e2e/chat-panel.spec.ts` pass unchanged, and so do the session-lock unit tests: the four session-lock requirements this change rewords (`topic-generation`, `node-grow`, `text-import`, `chat-panel`) still refuse every tree edit.
  - Verify: the 画布 line of PRD §5 names `Ctrl/Cmd+/`; the README's 对话面板 entry no longer says chat has no shortcut; `pnpm docs:check` passes.

Suggested fixture level: compact - three key cases over existing actions.
Minimal mergeable slice: 4.1 - each shortcut merges alone, with its own key on the PRD line.

## 5. Empty states

- [ ] 5.1 Guide the empty library (design D14).
  - The heading, the sentence and 新建导图 as the primary button, shown only when the list is loaded and empty.
  - Verify (unit, jsdom): the guide with no maps, with exactly one 新建导图 button in the primary variant and no other control; absent with one map, while loading and on a failed read; shown once the last map is deleted.
  - Verify (e2e): a new account sees the guide, with no dialog or overlay over the page, and its button creates a map; the guide shows again after a reload, and showing it adds no storage key and no cookie; evidence.
- [ ] 5.2 Guide the empty canvas (design D14).
  - `开始方式` and its three lines beside the topic form while the map is empty; with AI not configured, the manual line and the link 去模型设置 only.
  - Verify (unit, jsdom):
    - both variants, switched as soon as the store's `aiUnavailable` flag is set, by the status answer of 6.6 or by a request answered `ai-unavailable`;
    - the unavailable variant holds the link to `/settings` and no `AI 未配置` text of its own; the lines are text, and the link is the guide's only control;
    - absent on a map with a child or a floating node; back with the form after an undo empties the map; shown until the first op of a generation and gone after it.
  - Verify (e2e): the guide shows on a new map and leaves when a child is added; on an empty map it shows again after a reload and adds no storage key and no cookie; with the status answer stubbed to unavailable, a new map shows the manual line and 去模型设置 from the start; evidence of both variants.
- [ ] 5.3 Offer example prompts in the empty chat panel (design D14).
  - `可以这样问：` and the three buttons when the newest page is loaded and empty and no turn is pending; a button replaces the message input's text, focuses it and sends nothing, and is disabled whenever the input is.
  - Verify (unit, jsdom):
    - the guide; a button's effect on an empty input and on one that holds a draft;
    - absent with an entry, during a pending turn, while loading, after a failed read and with AI not configured, by the status answer of 6.6 and by a request answered `ai-unavailable`;
    - back after 清空对话 and after a first turn that failed with nothing arrived;
    - the buttons are disabled during another AI session and enabled once it ends; the guide holds no control but the three buttons.
  - Verify (e2e): on a map without history a button fills the input, nothing is sent, and the guide is gone after one turn; on another map without history it shows again after a reload and adds no storage key and no cookie; a new account that opens the library, a new map and its chat panel meets the guides of 5.1, 5.2 and this task and no dialog, overlay or highlight beyond them; evidence.

Suggested fixture level: compact - static guidance on three existing screens.
Minimal mergeable slice: 5.1 - the library guide merges alone. 5.2 waits for the status answer of 6.6. 5.3 lands last, after 5.1, 5.2, 6.6 and 8.3, because its e2e walks all three guides and its guide is absent on a negative status answer.

## 6. AI signals

- [ ] 6.1 Record truncation in the assemblers (design D11).
  - The Generate and Import assembler and the Grow assembler expose whether a cap dropped a node; an early stop on a complete skeleton does not set it. The flag is the assembler's: the provider port keeps its event kinds.
  - Verify (unit):
    - each bound of each kind sets the flag: the depth, per-parent and total bound of Generate and of Import, and the child cap of expand, reframe and examples;
    - children offered under a dropped node emit no op, are not invalid output and leave the flag as it was;
    - these do not set it: output inside the bounds, expand at exactly 7, an import target's existing children, the early stop, the turn limit of Generate and of Import, a Grow call ignored after the first, and condense;
    - the emitted ops are the same as before, and an attempt yields no event kind besides `op`, `usage` and `activity`.
- [ ] 6.2 Give the mock provider a script that exceeds a cap (design D11).
  - One deterministic Generate script that exceeds the per-parent bound, selected by the reserved topic `mock:over-cap`. Critical Path: the providers directory; no paid key.
  - Verify (unit): the script's calls give one parent more than 7 children and do not trim themselves; through the same validation and bounds that parent keeps exactly 7; two runs emit the same texts and structure with different ids; `mock:over-cap` as a Grow target's text or as an import's first line runs the default script; the other scripts are unchanged.
- [ ] 6.3 Put `truncated` in the `done` event (design D11).
  - Generate, Grow and Import answer `done` with `{ "truncated": <boolean> }`; Chat's `done` is unchanged. A retried request carries the flag of the attempt that completed it. `schemas/openapi.yaml`, its snapshot and the browser's stream parser follow; the parser hands the flag to the session.
  - TECH §5.6, the sentence that the `done` of 主题生成、节点生长与全文导入 "仍为 `{}`": it states `{ truncated }`.
  - Verify (unit):
    - the frame for a truncated and an untruncated run of each kind, with `truncated` its only field: 9 children offered to expand give 7 and `true`, 12 offered to an import parent give 10 and `true`;
    - an `error` frame after a dropped node carries no `truncated`; a retried request reports its completing attempt; Chat's `done` is unchanged;
    - the parser reads the flag; the three routes' other tests pass unchanged.
  - Verify (contract): `pnpm test:contract` with the updated snapshot, which describes the `done` data of the three routes as the required boolean `truncated` and nothing else; `pnpm smoke`.
  - Verify: TECH §5.6 no longer says the three routes' `done` is `{}`; `pnpm docs:check` passes.
- [ ] 6.4 Show the truncation notice (design D11).
  - A Generate, Grow or Import session that ends with `done` and `truncated` raises `AI 输出超出上限，超出的部分未加入导图` at level `info`; an error or a stop raises none; `精简完成：没有可精简的内容` wins.
  - Verify (unit, fake `AiSource`): each session kind raises it once, at level `info` and without an action; `truncated: false`, an error after applied ops, a stop and the empty condense do not; Chat never raises it, in the panel or as an editor notice.
  - Verify (e2e): the topic `mock:over-cap` ends with the notice, which shows that the route's `done` carried `truncated: true` and that the mock's attempt reported it; the map holds the capped number of children; the same topic stopped after its first op shows no notice; evidence of the truncation notice over the editor.
- [ ] 6.5 Add `GET /api/ai/status` (design D11).
  - 200 `{ "available": <boolean> }` for a signed-in user, 401 otherwise; false exactly for `ai-unavailable`; no provider call. `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory follow. TECH §8 gains the route's line: session and Session binding, the answer, no provider call.
  - Verify (unit): each resolution outcome: a platform provider, the mock, a user configuration without a platform provider, nothing configured, and a key that cannot be decrypted and a removed secret both answering true; no provider and no user endpoint is called; 401 without a session and with a stale Session binding.
  - Verify (contract): the snapshot; the smoke entries for 200 and 401; the inventory lists `/api/ai/status` as covered by `smoke/api.hurl`; `pnpm test:guardrails`.
  - Verify: TECH §8 has the line for `GET /api/ai/status`; `pnpm docs:check` passes.
- [ ] 6.6 Ask for the AI status when the editor opens a map (design D11).
  - A port and its browser adapter; the editor store sets `aiUnavailable` from a negative answer once per opened map. A positive answer and a failed request change nothing: neither clears a flag an AI request set, raises a notice or is retried.
  - The menu's disabled reason `AI 未配置` is shown by the reason field of #690 and its view of #692; this task only sets the flag earlier.
  - README Known Limitations, the AI 生成 entry: the clause `未配置模型服务时，首次提交会收到 503，之后本次编辑期间…` says instead that with no model service configured the AI entry points show `AI 未配置` from the moment the map opens. This is the entry `map-library` "Published canvas limitations" lists as "AI is optional".
  - `CONTEXT.md`, the map row of the context table: its list of ports and browser adapters gains the AI status port (an HTTP client over `/api/ai/status`).
  - Verify (unit, fake port):
    - one request per opened map; an available answer changes nothing; an unavailable answer sets the flag and raises no notice;
    - a network failure, a 500, a 401 and a malformed 200 body change nothing, raise no notice, the session-expiry notice included, and are not retried; an `ai-unavailable` answer to a later AI request still sets the flag;
    - an available answer that arrives after a Grow request set the flag does not clear it; the request starts no AI session and locks nothing.
  - Verify (unit, jsdom): with the flag set by the status answer, the node menu disables `AI 生长` and 导入文本… with the reason `AI 未配置`, Ctrl/Cmd+Enter sends nothing, and no `…失败：AI 未配置` notice is raised in the panel or the editor.
  - Verify (e2e): with the status answer stubbed to unavailable in the browser, the topic form and the chat panel show `AI 未配置` before any request, on a new map and on a populated one; with the answer held back, the map renders, Tab adds a child and the form offers Generate, and the form shows `AI 未配置` once the answer arrives; evidence.
  - Verify: the README's AI entry describes AI as optional and does not say a first submission answers 503; the map row of `CONTEXT.md` names the AI status port; `pnpm docs:check` passes.

Suggested fixture level: expanded - a streamed contract change across server, snapshot and client, and a new route.
Minimal mergeable slice: 6.1 - the flag merges alone; 6.5 is independent of it.

## 7. Version history

- [ ] 7.1 Add the `map_versions` table (design D7).
  - Migration `0007_map_versions.sql`: the columns, the composite foreign key with cascade, the index, row-level security enabled and forced with the owner policy, the grants.
  - `docs/engineering/database.md` gains the migration's line; `openspec/glossary.md` gains the term.
  - TECH §3, the table list: the `map_versions`（M6） line (`id, map_id, roots (jsonb), created_at，保留最近 20 版`) states the real columns, the composite key to `maps`, the cascade and the policy; the row-level-security paragraph below the list names the table.
  - `CONTEXT.md`, the account row of the context table, and `AGENTS.md` "Module Boundaries", the account row (`RLS persistence of maps and chat history`): both name map versions among what the account context persists. The `AGENTS.md` edit follows that file's own rules, its size guard and the owner's acceptance, and is flagged in the pull request.
  - Verify (integration):
    - the schema; row-level security enabled and forced, with the policy expression; `select`, `insert` and `delete` granted, and neither `update` nor ownership;
    - an update of a version by the application role is refused; a query without a user identity sees no rows and its insert is refused;
    - map deletion removes its versions, and a map saved again under the same id starts with none; another user's versions of the same map id are invisible.
  - Verify: the `map_versions` line of TECH §3, the account rows of `CONTEXT.md` and of `AGENTS.md`, `database.md` and the glossary read as above; `pnpm docs:check` passes.
- [ ] 7.2 Store a version on save (design D7).
  - `put` locks the stored row, applies the three conditions, writes the version with its node count and trims to the newest 20, all in its transaction.
  - TECH §3.1, the `map-store.ts` paragraph (`put` stores JSON verbatim under `(owner_id, id)` without stamping or validating): it adds that `put` locks the stored row and, under the three conditions, stores the overwritten `roots` as a version and trims to 20, in the same transaction.
  - PRD §5 "v1 做", the 存储 line: `版本历史（最近 N 次）` becomes the newest 20 versions per map, at most one per 10 minutes, with no expiry by age. PRD §9 开放问题: the item `版本历史保留多少次、多久` is removed, since the version-history record answers it.
  - Verify (integration):
    - the first save stores none; a changed save with no version stores the overwritten roots, not the incoming ones, with a node count over every root, collapsed descendants and floating roots included;
    - a changed save 9 minutes after the newest version stores none and one at exactly 10 minutes stores one; the condition reads the version with the highest id, whatever its creation time;
    - a title-only save, an unchanged save and a save that differs only in key order store none; a stored row of schema version 2 stores none;
    - two concurrent changed saves store one version, of the roots before both;
    - the 21st version deletes the oldest and leaves another map's 20 alone; a version 90 days old stays;
    - a save refused with 400 `invalid-map` stores none; a failing version insert leaves the map unchanged and the route answers 500;
    - a save that stores a version answers 204 as before: the route's existing tests and smoke entries pass unchanged.
  - Verify: the `map-store.ts` paragraph of TECH §3.1 describes the snapshot; the 存储 line of PRD §5 says 20; PRD §9 no longer lists the retention question; `pnpm docs:check` passes.
- [x] 7.3 List and restore versions in the store (design D7, D8).
  - A versions port in `src/contexts/map/domain/` with `list(mapId)` and `restore(mapId, versionId)`, implemented in the account context.
  - Restore in one transaction: lock, store the current roots as a version regardless of the 10-minute rule, replace the roots, set `updatedAt`, trim. It builds on the snapshot and the retention 7.2 put into the store's transaction.
  - `CONTEXT.md`, the map row of the context table: its list of ports gains the versions port, implemented by the account context; the account row's "Integration boundary" names it beside `MapRepository`.
  - `CONTEXT.md` Core Invariants: the map-metadata sentence says `updatedAt` is also set by the server on a version restore (design D8).
  - Verify (integration):
    - the list's order by id, whatever the creation times, its shape without `roots`, its bound of 20 and an empty list;
    - a restore returns roots that deep-equal the stored ones, a floating root with a collapsed, coloured child that carries a note included; restoring the version a save stored brings the overwritten roots back;
    - the current roots become a version whatever the newest version's age, also when they equal the restored ones; restoring the newest version takes a restore back;
    - the title is unchanged; `updatedAt` is the server's time, which puts the map first in the map list;
    - an unknown version, a version id beyond the id range, a version of another map and another user's map restore nothing; a map of schema version 2 is not restored;
    - restoring the oldest of 20 keeps its content and drops it from the list; a failing step leaves the map and its versions unchanged;
    - a save invoked during a held restore takes effect after it and stores no version; a changed save one minute after a restore stores none.
  - Verify: the map and account rows of `CONTEXT.md` name the versions port; `pnpm docs:check` passes.
- [x] 7.4 Add the version routes (design D8).
  - `GET /api/maps/{id}/versions` and `POST /api/maps/{id}/versions/{versionId}/restore` with the check order and answers of design D8. The restore checks, in order: session (401), content type (415), the map (404), the stored schema version (409 `unsupported-schema-version`), the version id (404). `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory follow.
  - TECH §8 gains the two routes' line: session and Session binding, the check order of each, the body not inspected, the 409.
  - Verify (unit):
    - each status of each route in its check order: 401 without a session and with a stale Session binding, before 404 and before 415; 415 before 404;
    - 404 for a map not owned, an unknown version, a non-decimal and an out-of-range version id and a version of another map, none of them changing a map or a version;
    - the restore does not inspect its body: `{ "roots": [] }` and `not json` restore as `{}` does;
    - a map of schema version 2 answers the 409 that `GET /api/maps/{id}` gives, with `found` 2, and restores nothing; the 409 comes after the map's 404 and before the version id's 404: on such a map the version id `abc` and an unknown decimal id both answer 409;
    - a store failure answers 500 `internal`;
    - the list returns only `id`, `createdAt` and `nodeCount`; the restore answers the body of `GET /api/maps/{id}`.
  - Verify (contract): the snapshot with every answer `map-versions` "Version routes published contract matches" lists, the restore's 409 with the `UnsupportedSchemaVersion` schema among them; smoke entries for the list, a restore, 401 and 404; the inventory lists both routes as covered by `smoke/api.hurl`; `pnpm test:guardrails`.
  - Verify: TECH §8 has the version routes' line; `pnpm docs:check` passes.
- [x] 7.5 Load and restore versions in the editor store (design D8).
  - The browser adapter of the port. The store's restore action: flush a pending save and wait; stop when it fails; post; then replace the document, clear the history and the selection, set the save status to saved without sending a save and raise `已恢复到 <time> 的版本` at level `info`. The restore goes through the in-session operation queue and account binding. A failure changes nothing and is reported to the dialog; a 401, of the flushed save or of the restore, closes the dialog and raises the session-expiry notice.
  - The replacement uses the store's existing document-load path, the one opening a map uses, and applies no TreeOp; unlike opening a map it keeps the chat state of the open map (design D8).
  - `CONTEXT.md` Core Invariants: the tree-state sentence says a version restore replaces the document without a TreeOp, as opening a map does.
  - The store exposes that a restore is in flight, from the invocation until it settles, the flush and the wait in the session queue included. A restore invoked while one is in flight is ignored.
  - Verify (unit, fake ports):
    - the sequence; a pending save settles before the restore is posted; a failed flush posts nothing and shows the save failure as usual;
    - a flush answered 401 posts no restore, signals the dialog to close and raises the session-expiry notice, not the save failure;
    - the in-flight state is set from the invocation, through a held flush and a held restore, and cleared when the flush fails and when the restore answers 200, 401 or 500 or gets no response; a second invocation during a held flush and during a held restore sends no request and changes nothing, and the first settles as it would alone;
    - the restore waits for an earlier operation of the session queue and carries the invoking account's Session binding, also after another account signed in;
    - on success the document carries the answer's `updatedAt`, no save is sent, the undo and redo history are empty and nothing is selected;
    - a restore that fails with 500, with 404 or without a response changes nothing: the document, the undo and redo history and the selection stay, and no editor notice is raised;
    - a restore answered 401 changes nothing, closes the dialog and raises the session-expiry notice, not the failure text;
    - the title and the chat state are untouched.
- [ ] 7.6a Add the 版本 button and the read-only 版本历史 dialog, at every width (design D8).
  - At 640 px and above: the button in the header slot after 导出. Below 640 px: no header button; 版本 is the overflow menu's entry directly after 导出, which 2.4b put last. Disabled while any AI session runs, the button and the entry alike.
  - The dialog on the shared dialog: reads on each opening, the loading presentation with `正在读取版本…`, `读取版本失败` with 重试, the row text `<time> · <n> 个节点`, the empty text. A row has no control yet: 7.6b adds its 恢复 button together with the restore, so no button ships that does nothing.
  - Verify (unit, jsdom):
    - the button after 导出 and before 对话, disabled during each session kind and enabled once it ends;
    - below 640 px the header row holds no 版本 button; the overflow menu's last two entries are 导出 and then 版本, for a regular user and for the administrator; the entry is disabled during a session and enabled once it ends, and opens the dialog;
    - each state of the dialog: loading; rows in the route's order with the formatted time, not the ISO string, and the node count; the empty text; a failed read with 重试, a 401 included and without the session-expiry notice;
    - the dialog is modal; each opening reads again; the dialog holds no control that stores a version; closing it sends no restore request.
  - Verify (e2e): with one version seeded by direct SQL, 版本 opens the dialog, which lists that version by time and node count; a map without versions shows the empty text; at 390 px the header stays one row without 版本, and 版本 in the overflow menu opens the dialog; evidence at 1280 px and at 390 px.
- [ ] 7.6b Restore a version from the dialog (design D8).
  - Each row gains its 恢复 button, named `恢复 <time> 的版本` and the row's only control. 恢复 opens the shared confirmation with its sentence and 恢复 and 取消; confirming runs the restore of 7.5. While it is in flight the dialog shows `正在恢复…`, disables every 恢复 and its close control, and ignores Escape and a press outside. `恢复失败，请重试` is an alert above the list. A flushed save or a restore answered 401 closes the dialog, so the session-expiry notice and its 重新登录 link can be reached.
  - Verify (unit, jsdom):
    - each 恢复 is named by its own row's time and is the row's only control; closing the dialog without activating one restores nothing;
    - the confirmation's sentence and its two buttons; 取消 and Escape send nothing and keep the list;
    - in flight, with the restore held and with the flushed save held: `正在恢复…` with `role="status"`; the 恢复 buttons of every row disabled and exactly one restore request sent; the close control disabled; Escape and a press outside leave the dialog open; with a node selected beforehand, Ctrl/Cmd+Enter and Ctrl/Cmd+/ do nothing and 导出, 版本 and 对话 cannot be activated, so no AI request is sent and nothing is exported;
    - once a held restore answers 200 the dialog closes; once it answers 500 `正在恢复…` goes, the 恢复 buttons are enabled and Escape closes the dialog;
    - a failed flush keeps the dialog open with 保存失败 in the header, its 恢复 buttons enabled again;
    - a flush answered 401 closes the dialog, and the session-expiry notice with its 重新登录 link can be reached; no restore request was sent;
    - `恢复失败，请重试` with `role="alert"` above the list; still shown while the next confirmation is open, gone once it is confirmed, and gone after the dialog is closed and opened again;
    - a restore answered 401 closes the dialog and shows the session-expiry notice with its 重新登录 link and no `恢复失败，请重试`.
  - Verify (e2e): edit and save, wait out the rule with a version seeded 10 minutes back by direct SQL, edit and save again, open the dialog, restore, and the canvas shows the earlier content with 已保存, nothing selected, the `info` notice, an empty undo history and the unchanged link, title and chat turns; the restore is the only request sent after the confirmation; with the restore request held, Escape leaves the dialog open with `正在恢复…`; a reload shows the restored content; evidence of the confirmation and of the dialog in flight.

Suggested fixture level: expanded - a migration, a transaction rule with timing, two routes and a dialog.
Minimal mergeable slice: 7.1 - the table merges alone; 7.2 then keeps versions before anything reads them. 7.6a shows the list read-only; 7.6b adds the restore.

## 8. Chat history pages

The panel lists the whole history on main after every task of this group: no slice hides turns the user could see before. From 8.1b the browser adapter reads every page for a read without `before`; that one loop stays through 8.2 and goes in 8.3, the task that adds the button.

- [ ] 8.1a Page the history read in the store (design D9).
  - The account context's chat store reads one page: 50 turns and the dividers among them, the newest page or the page before an entry, and says whether an older turn exists. It is the store's one history query, extended: called without a page, as the route calls it until 8.1b, it returns the whole history as before, so the store holds no second implementation.
  - Verify (integration):
    - 0, 50, 51 and 120 turns; reading page after page returns every entry once;
    - a divider among a page's turns is included and not counted; a divider between two pages is on the newer page; a divider after the newest turn is on the newest page;
    - `before` at a page boundary; a `before` beyond every id and `before=0` bound the page and are no error;
    - the model-side history of 120 turns is unchanged; after a clear the newest page is empty with no older turn;
    - called without a page, the query returns all 120 turns as before, and the route's existing tests and smoke entries pass unchanged.
- [ ] 8.1b Page the history route (design D9).
  - The route answers `{ entries, hasMore }` from the paged read of 8.1a, takes `?before=`, and answers 400 `invalid-cursor` for an empty or non-decimal value, checked after the session and before the map. The store query's call without a page goes with this, its last caller. `schemas/openapi.yaml`, its snapshot and `smoke/api.hurl` follow.
  - The browser adapter keeps its present signature and still hands the panel the whole history: it reads the newest page and follows `before` with the id of the oldest entry it holds until `hasMore` is false, and fails as one read when any page fails. This loop is the group's one temporary piece: 8.2 leaves it in place and 8.3 deletes it.
  - TECH §8, the 对话历史读取与清除 line (`GET 依次以 401、404 拒绝，成功返回按时间从旧到新的 { entries }`): it states 401, 400 `invalid-cursor`, 404, the `before` parameter, pages of 50 turns and `{ entries, hasMore }`.
  - Verify (unit): the route's statuses in their order: 401 before 400; 400 `invalid-cursor` for `abc`, `-1`, `1.5` and an empty value, before 404; the clear route's tests pass with the read after a clear answering `{ "entries": [], "hasMore": false }`.
  - Verify (unit, adapter): a history of 120 turns answered in three pages reaches the caller as 120 entries in order, each once, through three requests, the second and third carrying `before`; a failure of the second page fails the read; a 401 on any page is reported as today.
  - Verify (contract): the snapshot with the `before` parameter, `hasMore` and the 400; smoke entries for the newest page with its `hasMore`, an older page and 400, beside the existing 401, 204 and 404.
  - Verify (e2e): a map seeded with 60 turns lists all 60 in the panel; `e2e/chat-panel.spec.ts` passes unchanged.
  - Verify: the 对话历史 line of TECH §8 reads as above; `pnpm docs:check` passes.
- [ ] 8.2 Load older pages in the editor store (design D9).
  - The port's `list(mapId, before?)` returns the entries and `hasMore`. The store keeps `hasMore`, loads the next older page above the entries it has, drops an answer that arrives after the panel closed, the history was cleared or another map opened, and records a failed read. Reopening the panel sends no request and keeps the loaded entries. The store is in its final form: it holds nothing temporary.
  - The adapter: with `before` it reads that one page. Without `before` it keeps the loop of 8.1b and answers the whole history with `hasMore` false. So until 8.3 the panel still lists every turn, and nothing in the product reaches the store's older-page action, as nothing reaches 7.3 before 7.4.
  - `chat-panel` "First open loads only the newest page" is proven here at the store, with a fake port: one read, without `before`. In the product it holds from 8.3, which removes the adapter's loop.
  - Verify (unit, adapter): with `before`, one request and that page's `hasMore`; without it, the loop's test of 8.1b passes unchanged.
  - Verify (e2e): a map seeded with 60 turns still lists all 60 in the panel; `e2e/chat-panel.spec.ts` passes unchanged.
  - Verify (unit, fake port):
    - the first page, read without `before`; an older page read with `before` set to the id of the oldest listed entry, a divider's included, and prepended; `hasMore` turning false; a clear resets `hasMore`;
    - a failure is recorded, leaves the list and retries with the same `before`; a 401 raises the session-expiry notice and records no failure;
    - an answer or a failure that arrives after the panel closed, the history was cleared or another map opened is dropped, and after the panel is reopened no read counts as in flight, so the button is enabled;
    - turns settled since the read stay at the end; a summary stored in this visit adds no divider when an older page loads;
    - reopening after an older page, after a settled turn and after every page sends no read and keeps the list and `hasMore`; after a failed first read reopening reads again; another map forgets the history.
- [ ] 8.3 Add 加载更早 to the chat panel (design D9).
  - The adapter's loop of 8.1b and its test are deleted: a read without `before` answers the newest page with its `hasMore`, so the panel opens with one page and older pages load on request. The "lists all 60" e2e of 8.1b and 8.2 is replaced by the one below.
  - The button above the oldest entry while `hasMore`; `正在加载…` and disabled during the read; disabled while a turn is pending or the history is being cleared; the entry being read keeps its place on screen; `读取更早的对话失败，请重试` inside the panel on failure, with the lifetime of design D9; usable during a Generate, Grow or Import session.
  - Verify (unit, jsdom):
    - each state of the button: absent before the newest page is loaded, when `hasMore` is false and after a clear; above a divider when that is the oldest entry; `正在加载…` and disabled during the read; disabled under its own label while a turn is pending and while a clear is in flight, and enabled again when the clear fails; enabled during a Grow session;
    - the failure text above the message input, with no control and not as an editor notice; gone on the next activation, when the panel closes and after a successful clear; kept after a sent message and after a failed clear; a 401 shows the session-expiry notice and no failure text;
    - the panel's existing list tests pass unchanged.
  - Verify (unit, adapter): a read without `before` sends one request and returns that page with `hasMore` true for a history of 120 turns.
  - Verify (e2e): a map seeded with 60 turns shows 50 and the button; activating it shows all 60, keeps the entry in view at its distance from the top with the list not at its end, and removes the button; the scroll scenarios of `e2e/chat-panel.spec.ts` pass unchanged; evidence.

Suggested fixture level: expanded - a paged query with boundary cases, a contract change and a scroll-anchored control.
Minimal mergeable slice: 8.1a - the paged store read merges alone, the route still reading the whole history through the same query. 8.1b and 8.2 each merge alone because the adapter still reads every page and the panel lists the whole history; 8.3 is the first slice in which the panel shows one page, and it brings the button.

## 9. Account

- [ ] 9.1 Require 6 characters when a password is set by registration (design D10).
  - Registration rejects a password shorter than 6 with 400 `invalid-input`; sign-in keeps 1–256. This task adds the rule as one function in the account context; the password change (9.4) reuses it and adds no second one. `schemas/openapi.yaml` states the bound.
  - Every test, fixture and e2e journey that registers with a shorter password takes one of at least 6 characters, with the sign-ins that reuse it. Among them: the unit tests of the register route, of `account-services` and of the account context's `auth`; the registration cases of `CredentialsForm.test.tsx`; and the registrations with `pw`, through the API and through the form, in `e2e/account-auth.spec.ts`, `e2e/m2-acceptance.spec.ts` and `e2e/account-admin.spec.ts`. A test that proves a short password still signs in keeps it and stores that account without the registration rule.
  - TECH §3.1, the sentence `Registration and sign-in accept exact strings: username 1–64 and password 1–256 UTF-16 code units`: registration accepts a password of 6–256, sign-in 1–256.
  - Verify (unit): registration refuses 5 characters and accepts 6, 256 and `😀😀😀`; its other bounds answer 400 as before; sign-in accepts 1 and 256 characters and answers 400 for an empty and a 257-character password; an account with a 2-character password still signs in; the existing registration tests (taken username, exact usernames, hashed password) pass.
  - Verify (contract): the snapshot; a smoke entry for the 400.
  - Verify (e2e): `e2e/account-auth.spec.ts`, `e2e/m2-acceptance.spec.ts` and `e2e/account-admin.spec.ts` pass with no change but the passwords.
  - Verify: the password bounds in TECH §3.1 read as above; `pnpm docs:check` passes.
- [ ] 9.2 Ask for the password twice on the registration form (design D10).
  - The 确认密码 field; `密码至少 6 位` beside 密码, else `两次输入的密码不一致` beside 确认密码, both before sending; the confirmation is not sent.
  - `submitCredentials` in `e2e/support/credential-hydration.ts`, the one shared synchronization of `account-auth` "Browser sign-in evidence respects hydration boundaries": when the action is 注册 it also fills 确认密码, with the password unless the caller passes another value, which the mismatch journey does. It still waits for the hydration marker first and still fills nothing more for 登录. The requirement's wording holds as it is: the helper stays the one shared synchronization.
  - The steps that fill a credential form without the helper, in `e2e/account-auth-native.spec.ts` and `e2e/account-auth.spec.ts`, address 密码 by its exact label: on the registration form the loose label `密码` now also matches 确认密码.
  - Verify (unit, jsdom): each message beside its field and their order: a short password with a mismatch shows only the first, and after the password is fixed only the second, neither sending a request; a matching pair sends one request with `username` and `password` only; the sign-in form has no 确认密码 field, checks no length and sends a 3-character password.
  - Verify (e2e): a mismatch, sent through the helper's override, and a short password stay on the form; a valid pair registers and lands on `/` signed in; every journey that registers through the form, in `e2e/account-auth.spec.ts`, `e2e/m2-acceptance.spec.ts` and `e2e/account-admin.spec.ts`, passes with no change of its own, the helper filling 确认密码 for it; `e2e/account-auth-native.spec.ts` passes once its two `密码` locators are exact; evidence.
- [ ] 9.3 Name the admin with `ADMIN_USERNAME` (design D10).
  - The optional key in `src/shared/env.ts`. Registration makes an account admin only when its username equals the key and no admin exists; the lock and the unique index stay.
  - The Playwright verification server sets the key to `e2e-admin`, so `e2e/global-setup.ts` keeps its assertion that the first account is admin. `smoke/api.hurl` needs no key and asserts that the account it registers is not the admin. `.env.example` documents the key.
  - `docs/engineering/database.md`: the paragraph that tells the developer to register the owner account before `pnpm smoke` ("否则第一个随机 smoke 用户会成为管理员") names the key instead and gives the promotion statement for an account registered earlier; in its `## Known Limitations`, the entry `首位注册用户即唯一管理员的流程要求部署者控制首次访问顺序` states that the administrator is the account `ADMIN_USERNAME` names, and keeps its clause on recovery.
  - TECH §3.1: `Registration persistence owns duplicate detection (username-taken), identity and first-admin assignment` and `Registration awaits transaction advisory lock … before a separate insert determines first-admin status` both state the new rule: the insert makes the account admin when its username equals the injected admin name and no admin exists.
  - Verify (unit): the key's validation: set, unset, empty and 65 characters.
  - Verify (integration):
    - the named account becomes admin, as the first registrant and after another one; another first registrant does not; `Owner` and `owner` followed by a space do not;
    - unset or empty, nobody does; with an admin present the named account does not; an existing admin stays with the key unset or changed; setting the key promotes no account already registered;
    - racing registrations, of `owner` with `alice` and of `owner` twice, leave exactly one admin;
    - the statement `database.md` gives, run as the migration role, promotes an account when no admin exists, and `users_single_admin` refuses a second admin;
    - the Playwright server's environment sets the key to `e2e-admin`.
  - Verify (contract): `pnpm smoke` passes against a server without the key and asserts `isAdmin` false on its registration.
  - Verify (e2e): `e2e/account-admin.spec.ts` passes unchanged; `e2e/global-setup.ts` gets `isAdmin` true for `e2e-admin`. One run with the key removed from the server's environment fails in the setup; it is recorded in the pull request and not committed.
  - Verify: `.env.example` names the key and what it does; `database.md` gives the statement and says to run it as the migration role, and neither its smoke paragraph nor its Known Limitations says the first registrant becomes the administrator; the two sentences of TECH §3.1 state the `ADMIN_USERNAME` rule; `pnpm docs:check` passes.
- [ ] 9.4 Change one's own password in the account context (design D10).
  - A use case that checks the new password's rule with the function 9.1 added, verifies the current password, and calls a repository method that swaps the hash only if it is unchanged and deletes every other session of the account in one transaction.
  - `CONTEXT.md`, the account row of the context table ("Owns": `identity (username + scrypt hash), server sessions, admin password reset, …`): it names the self-service password change beside the admin reset. TECH §3.1 gains the use case and the repository method in its account-core description.
  - Verify (unit): a short new password, refused by the same function registration uses; a wrong current password; a current password shorter than 6 that verifies; a new password equal to the current one; success.
  - Verify (integration):
    - the other sessions are gone and the requesting one works; another account's session stays; the old password no longer signs in and the new one does;
    - a wrong current password changes no hash and ends no session;
    - a hash changed in between by an admin reset answers `invalid-credentials` and changes nothing: the reset's temporary password signs in and the new password does not;
    - a transaction that fails after the swap leaves the old hash and every session;
    - an admin reset after a self-service change ends every session of the account, and its temporary password signs in.
  - Verify: the account row of `CONTEXT.md` names the self-service password change; TECH §3.1 describes it; `pnpm docs:check` passes.
- [ ] 9.5 Add `POST /api/auth/password` (design D10).
  - The check order and answers of design D10 and `account-password`: 401, 415, 413 `too-large` above 16384 bytes, 400, 403, then 204. `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory follow.
  - TECH §8: the body-limit line (`主题生成、注册和登录为 16 KiB`) names the password change among the 16 KiB bodies, and the password line gains the route: its check order, 403 for a wrong current password, and the other sessions ended on success.
  - Verify (unit):
    - each status in order: 401 without a session or with a stale Session binding, before 415 and before 413; 415; 413; 400 before 403; 403; 204;
    - 413 for a declared and for a streamed overflow, before the body is parsed or a password verified; a body of exactly 16384 bytes and malformed UTF-8 answer 400;
    - 400 for a body that is not JSON, an array, a missing member, a number as `newPassword`, and a new password of 5 or of 257 characters; 6, 256 and `😀😀😀` answer 204;
    - a request that fails a check changes no hash and no session.
  - Verify (contract): the snapshot with 204, 400, 401, 403, 413 and 415; smoke entries for 204, 400, 401, 403 and 415; the inventory lists `/api/auth/password` as covered by `smoke/api.hurl`; `pnpm test:guardrails`.
  - Verify: the two lines of TECH §8 read as above; `pnpm docs:check` passes.
- [ ] 9.6 Add the 修改密码 section to the settings page (design D10).
  - Below the provider form and outside it: 当前密码, 新密码, the button and the messages of design D10 at their places, the session-expiry message included; success empties both fields and a failure keeps them. The request carries the session binding.
  - README Known Limitations, the entry `密码修改与找回` ("不支持用户自助修改或找回密码，只能由管理员重置"): it is cut down to recovery. A forgotten password is reset by the administrator only, and a forgotten administrator password cannot be recovered; nothing says a user cannot change their own password.
  - PRD §5 "v1 做", the 账号 line: it names the self-service password change beside the administrator's reset.
  - Verify (unit, jsdom):
    - two fields, one button and no confirmation field, below the provider form;
    - each message at its place: `密码至少 6 位` with no request sent; 403 beside 当前密码; 401 under the section without navigating; 500, 400 and a network failure; the fields emptied on 204 and kept otherwise;
    - a new press replaces the message of the press before it, a success after a failure and a failure after a success;
    - one request with both values and the Session binding captured when the section mounts, sent empty when the cookie is absent; a section left open across an account switch sends the old binding and shows the session-expiry message;
    - the section works while the provider form is disabled, and its messages stay out of the form.
  - Verify (e2e): with two signed-in browser contexts of one account, a change in the first keeps it signed in and sends the second to `/login?next=%2F` on its next load of `/`; the new password signs in; after an admin reset the temporary password signs in to `/` with no redirect and no prompt, and the section replaces it; evidence.
  - Verify: the README's password entry is about recovery only; the 账号 line of PRD §5 names the self-service change; `pnpm docs:check` passes.

Suggested fixture level: expanded - the account context and public authentication routes (Critical Paths) with session side effects.
Minimal mergeable slice: 9.1 - the rule and its one function merge alone. 9.3 is independent of it. 9.4 follows 9.1 because it reuses that function.

## 10. Interop check and close

- [ ] 10.1 (owner) Open the exports in Obsidian and XMind (design D16).
  - The owner exports one map with notes and a floating root, opens the Markdown file in Obsidian and imports the OPML file into XMind, and records the result in the Epic. This is a checklist item of the Epic, not an implementation issue. A defect found here amends design D2 and its task before 10.2.
  - XMind passes when: every node is present with its exact title; the nesting is the map's; each note appears as the topic's note; every floating root is imported, as a separate top-level topic or sheet, with its subtree; and titles holding `&`, `<`, `>`, `"` read as typed. A lost node, note or floating root, or a changed title, is a defect that amends design D2's OPML rules.
  - The map holds what the Markdown escaping exists for, so the check exercises it. Titles: `~~删除~~`, `==高亮==`, `$5 到 $10`, `%%隐藏%%`, `a | b`, `见 ^abc`, `# 标题`, `- 待办`, `https://www.example.com/a_b?x=1&y=%20`, `www.example.com` and `me@example.com`. One note with the lines `~~~`, a text line, `===`, an empty line, a line that starts with four spaces and the line `参考 https://a.com/?x=1`. In Obsidian each title and each note line reads as the text typed: no strikethrough, highlight, formula, hidden comment, table, heading or code block appears, and the nodes after the note are still list items. Each web address reads as typed, without a backslash and not as a link; the mail address reads as typed, as a link or as text.
- [ ] 10.2 Implement the decision records, close the milestone wording and archive the change.
  - Move the four records to `decisions/implemented/`.
  - Add an amendment note to decision 0055 that links the chat-history record (design D12, record 4) as the record that closes 0055's deferred item on history paging, retention and two-tab locking. Lines are added; 0055's text, including that item's "Revive before the first deployment", is not rewritten.
  - Milestone wording only: the 目标 cell of the M6 row of PRD §8 (its 验收 cell belongs to `m6-intranet-release` task 5.4), the M6 row of TECH §9, and the 导出 row of TECH §2, which names `html-to-image` and now states the hand-written SVG serialiser and the PNG rasterised from it. Every other doc statement was edited by the task that made it false.
  - README Known Limitations: this task edits no entry. It checks what 2.4b, 3.4, 3.5, 4.3, 6.6 and 9.6 left against `map-library` "Published canvas limitations".
  - After the archive, edit the lines a delta cannot change (design D15a): the Purpose line of `account-auth` and the sentence "There is no other way to change a password" in `account-admin` "Admin password reset".
  - Verify: decision 0055 carries an added line that links the chat-history record, and its deferred-item line reads as before.
  - Verify: the README's `## Known Limitations` holds the six entries the requirement lists, the AI entry describing AI as optional, and the SVG font entry of 3.4; none states that there is no AI, that export is unsupported or that a user cannot change their own password; `pnpm decisions:check` and `pnpm docs:check` pass without a README exemption; `openspec validate --specs --strict` passes after `openspec archive m6-export-and-history --yes`, run after `m6-ui-foundation` has archived.
  - Verify: a search of PRD, TECH, `CONTEXT.md` and `docs/engineering/database.md` finds none of the statements the earlier tasks' verify clauses name as false: `html-to-image` as the export library, `最近 N 次`, the retention question in PRD §9, `{ entries }` without `hasMore`, a `done` of `{}` for the three AI routes, the first registrant as administrator, password 1–256 for registration, and the two `CONTEXT.md` Core Invariant sentences without their restore clause.

Suggested fixture level: none - one owner check and the closing documentation.
Minimal mergeable slice: atomic - 10.2 closes the change after every other task and the owner's check.

## Spec coverage

| Capability         | Requirement                                                                                         | Tasks                        |
| ------------------ | --------------------------------------------------------------------------------------------------- | ---------------------------- |
| `account-auth`     | Sign-in accepts passwords shorter than the registration minimum                                     | 9.1, 9.2                     |
| `account-auth`     | Open registration with a username and password                                                      | 9.1, 9.2                     |
| `account-auth`     | The administrator is the account named by ADMIN_USERNAME                                            | 9.3                          |
| `account-password` | A signed-in user changes their own password                                                         | 9.4, 9.5                     |
| `account-password` | Password change bodies are byte-bounded                                                             | 9.5                          |
| `account-password` | A password change swaps the hash and ends the account's other sessions                              | 9.4                          |
| `account-password` | The password route is registered in the API contract                                                | 9.5                          |
| `account-password` | The settings page has a 修改密码 section                                                            | 9.6                          |
| `account-password` | Self-service change exists beside the admin reset                                                   | 9.4, 9.6                     |
| `ai-availability`  | AI status route                                                                                     | 6.5                          |
| `ai-availability`  | AI status published contract matches                                                                | 6.5                          |
| `ai-availability`  | The editor asks for the AI status once when it opens a map                                          | 6.6                          |
| `ai-availability`  | A negative status answer shows every AI 未配置 state before any AI request                          | 6.6                          |
| `ai-generate-api`  | Success streams op events and exactly one terminal event                                            | 6.3, 6.4                     |
| `ai-grow-api`      | Grow streams op events and exactly one terminal event                                               | 6.3                          |
| `ai-import-api`    | Import streams op events and exactly one terminal event                                             | 6.3                          |
| `ai-provider`      | An attempt reports whether a cap dropped a node                                                     | 6.1, 6.3                     |
| `ai-provider`      | The mock provider has one script that exceeds a cap                                                 | 6.2, 6.4                     |
| `chat-history`     | The panel sees every turn and where summaries took over                                             | 8.1a                         |
| `chat-history`     | History read route                                                                                  | 8.1a, 8.1b                   |
| `chat-history`     | History routes published contract matches                                                           | 8.1b                         |
| `chat-history`     | History clear route                                                                                 | 8.1b                         |
| `chat-panel`       | 加载更早 loads the next older page                                                                  | 8.2, 8.3                     |
| `chat-panel`       | 加载更早 shows when it is reading and when it cannot be used                                        | 8.3                          |
| `chat-panel`       | A failed older-page read is shown inside the panel                                                  | 8.2, 8.3                     |
| `chat-panel`       | The stored history loads when the panel first opens for a map                                       | 8.2, 8.3                     |
| `chat-panel`       | Chat shares the AI session lock                                                                     | 4.3                          |
| `chat-panel`       | The panel lists turns and summary dividers                                                          | 8.2, 8.3                     |
| `chat-panel`       | The list follows the newest turn                                                                    | 8.3                          |
| `editor-shortcuts` | Ctrl/Cmd+/ opens and closes the chat panel                                                          | 4.3                          |
| `editor-shortcuts` | Ctrl/Cmd+/ matches the character whatever Shift is                                                  | 4.3                          |
| `editor-shortcuts` | Ctrl/Cmd+. collapses or expands the selected node                                                   | 4.1                          |
| `editor-shortcuts` | Shift+Enter edits the selected node's note                                                          | 4.2                          |
| `editor-shortcuts` | The shortcuts are inert during composition, under a menu or a modal dialog, and during a title edit | 4.1, 4.2, 4.3                |
| `editor-shortcuts` | The node menu shows the two shortcut hints                                                          | 4.1, 4.2                     |
| `editor-shortcuts` | Existing keys keep their behaviour                                                                  | 4.2, 4.3                     |
| `empty-states`     | The library with no maps shows a start guide                                                        | 5.1                          |
| `empty-states`     | The empty canvas shows a start guide beside the topic form                                          | 5.2                          |
| `empty-states`     | The chat panel with no history suggests three messages                                              | 5.3                          |
| `empty-states`     | Guides are static and cannot be dismissed                                                           | 5.1, 5.2, 5.3                |
| `map-export`       | Export runs in the browser from the editor's map                                                    | 2.4b, 3.5                    |
| `map-export`       | The 导出 menu offers four formats in a fixed order                                                  | 2.4b, 3.4, 3.5               |
| `map-export`       | 导出 is an overflow menu entry below 640 px                                                         | 2.4b, 3.5, 7.6a              |
| `map-export`       | 导出 is disabled during an AI session                                                               | 2.4b                         |
| `map-export`       | Export files have fixed names and types                                                             | 2.4a, 2.4b, 3.4, 3.5         |
| `map-export`       | A failed export raises a notice and a successful one shows nothing                                  | 2.4b, 3.4, 3.5               |
| `map-export`       | Text formats carry every node in tree order                                                         | 2.1, 2.2, 2.3, 2.4b          |
| `map-export`       | Markdown output                                                                                     | 2.2, 2.4b                    |
| `map-export`       | OPML output                                                                                         | 2.3                          |
| `map-export`       | Images show the whole map expanded                                                                  | 3.2, 3.3, 3.4                |
| `map-export`       | Image titles wrap at the canvas's node width limit                                                  | 3.2, 3.4                     |
| `map-export`       | Image node sizes, positions and bounds                                                              | 3.2, 3.3                     |
| `map-export`       | The SVG is written from a fixed set of elements                                                     | 3.3                          |
| `map-export`       | Image colours come from the export palette                                                          | 3.1, 3.3, 3.4                |
| `map-export`       | The SVG font limitation is published                                                                | 3.4                          |
| `map-export`       | The PNG is rasterised from the SVG at scale 2 within the canvas limits                              | 3.5                          |
| `map-export`       | The export context reaches the map context only through its ACL                                     | 2.1, 2.2, 2.3, 3.2, 3.3, 3.4 |
| `map-library`      | Published canvas limitations                                                                        | 3.5, 6.6, 9.6, 10.2          |
| `map-persistence`  | Saves stamp updatedAt                                                                               | 7.3, 7.5                     |
| `map-versions`     | Versions are stored per map and isolated per user by row-level security                             | 7.1                          |
| `map-versions`     | A version holds a map's roots and their node count                                                  | 7.2, 7.3                     |
| `map-versions`     | A save stores the overwritten roots as a version                                                    | 7.2, 7.3                     |
| `map-versions`     | A version holds the overwritten content, not the incoming one                                       | 7.2, 7.3                     |
| `map-versions`     | A map keeps at most 20 versions                                                                     | 7.2, 7.3                     |
| `map-versions`     | Saving keeps its API contract                                                                       | 7.2                          |
| `map-versions`     | Version list route                                                                                  | 7.3, 7.4                     |
| `map-versions`     | Version restore route                                                                               | 7.3, 7.4                     |
| `map-versions`     | A restore replaces the map's roots in one transaction                                               | 7.3                          |
| `map-versions`     | Version routes published contract matches                                                           | 7.4                          |
| `map-versions`     | The 版本 button opens the version history                                                           | 7.6a                         |
| `map-versions`     | The 版本历史 dialog lists the map's versions                                                        | 7.6a, 7.6b                   |
| `map-versions`     | 恢复 asks for confirmation                                                                          | 7.6b                         |
| `map-versions`     | Restoring replaces the editor's document                                                            | 7.5, 7.6b                    |
| `map-versions`     | A restore in flight holds the dialog                                                                | 7.5, 7.6b                    |
| `map-versions`     | A failed restore changes nothing in the editor                                                      | 7.5, 7.6b                    |
| `node-grow`        | Generation and Grow share one session lock                                                          | 4.3                          |
| `notices`          | A truncated AI session raises an info notice                                                        | 6.4                          |
| `text-import`      | Import shares the AI session lock                                                                   | 4.3                          |
| `topic-generation` | Tree editing is locked while generating                                                             | 4.3                          |
