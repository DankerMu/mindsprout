# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D15:

- Serialisers, wrapping and file names live in `src/contexts/export/domain/` and import nothing outside it. `src/contexts/export/acl/map.ts` is the only file of the export context that imports the map context.
- Measurement, the palette read, rasterising and the download live in `src/components/`.
- Ports the editor uses live in `src/contexts/map/domain/`; editor state lives in `src/contexts/map/application/editor-store/`; browser adapters live in `src/contexts/map/infrastructure/persistence/`.
- Version storage, the paged chat read, the password change and the admin rule live in `src/contexts/account/`; the truncation flag lives in `src/contexts/ai/`.

**Built on `m6-ui-foundation`.** A task that touches a surface that change rebuilds names the issue it waits for (Epic #659). It uses that change's shared components, tokens, notice levels and layouts; it adds no CSS Module and no colour literal.

**Critical Paths.** These tasks touch a Critical Path of `AGENTS.md` and need the full cross-review with the evidence that table names:

- `db/migrations/` and `src/contexts/account/`: 7.1, 7.2, 7.3, 8.1, 9.1, 9.3, 9.4.
- `src/app/api/` and `src/app/server/`: 6.3, 6.5, 7.4, 8.1, 9.5. Each updates `schemas/openapi.yaml`, its snapshot and `smoke/api.hurl` in the same pull request.
- `constraints.yaml`: 6.5, 7.4 and 9.5 each add their new route to its key-route inventory, flag the edit in the pull request and attach `pnpm test:guardrails` evidence.
- `src/contexts/ai/infrastructure/providers/`: 6.2 (the mock only; no paid key).

No task uses a paid key, changes a gate's threshold, or adds a dependency.

**Tests and docs.**

- TDD is required, and coverage is at least 90% per file. Every new `src/**` file ships its paired test.
- New behaviour a user can see names its new Playwright mock scenarios in its verify (e2e) clause.
- Each task lands the docs that its own work makes stale. Its verify clause names those doc lines.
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

**Scenario coverage.** The table in "Spec coverage" at the end maps every requirement of this change to the tasks that prove it. A task's verify clause covers every scenario of the requirements mapped to it; where a requirement has several tasks, each task covers the scenarios of its own part. 1.1 and 10.1 have no row: 1.1 is documentation and 10.1 is the owner's check. Four scenarios have no automated tier and their task says so: `map-export` "No export route" (its `src/app/api/` half) and "No colour literal in code" are review-only; `map-export` "A serialiser imports the map context" and `account-auth` "Playwright setup fails without its administrator" are each one run recorded in the pull request.

**Ordering.** Every edge below is a real dependency. `#n` is an issue of `m6-ui-foundation`.

1. No prerequisites inside this change: 1.1. Every other task needs 1.1.
2. Export, text: 2.2 and 2.3 need 2.1. 2.4 needs 2.2, 2.3, #670, #678 and #680.
3. Export, images: 3.1 needs #661 and #685. 3.2 needs 2.1 and #684. 3.3 needs 3.2. 3.4 needs 2.4, 3.1 and 3.3. 3.5 needs 3.4.
4. Shortcuts: 4.1 needs #686 and #691. 4.2 needs #691, #693 and #702. 4.3 needs #695 and #701.
5. Empty states: 5.1 needs #675. 5.2 needs #682. 5.3 needs 8.3.
6. AI signals: 6.3 needs 6.1. 6.4 needs 6.2, 6.3 and #680. 6.6 needs 6.5.
7. Versions: 7.2 and 7.3 need 7.1. 7.4 needs 7.3. 7.5 needs 7.4, #677 and #680. 7.6 needs 7.5, #664, #672, #678 and #694. 7.7 needs 2.4, 3.5, 7.6 and #700.
8. Chat pages: 8.2 needs 8.1. 8.3 needs 8.2, #695 and #696.
9. Account: 9.2 needs 9.1 and #669. 9.5 needs 9.4. 9.6 needs 9.1, 9.5 and #672.
10. Close: 10.1 needs 2.4. 10.2 needs every other task and #705.

## 1. Decisions

- [ ] 1.1 Add the four proposed decision records (design D12).
  - Under `decisions/proposed/`, with the next free numbers: export; version history; accounts before the release (amends decision 0023); chat history paging and AI signals (closes the item decision 0055 deferred).
  - Each record states what it supersedes or amends, and the revive condition of every item recorded as not built.
  - Verify: `pnpm decisions:check` passes.

Suggested fixture level: none - four documents checked by one gate.
Minimal mergeable slice: atomic - the records are cross-referenced and land together.

## 2. Export: text formats

- [ ] 2.1 Add the export read model and its door to the map context (design D1).
  - `src/contexts/export/domain/`: the read model, one tree of `{ title, note, color, children }` per root.
  - `src/contexts/export/acl/map.ts`: turns a `MindMap` into the read model with every node, collapsed or not, the primary tree first and floating roots in `roots` order.
  - The `.gitkeep` of a directory goes when its first file arrives.
  - Verify (unit): order, notes, colours and collapsed subtrees survive the conversion, and `collapsed` itself is not carried; `pnpm boundaries` passes with `acl/map.ts` the only file of the export context, tests aside, that imports the map context.
  - Verify (unit): a probe import of `src/contexts/map/` from a file under `src/contexts/export/domain/` fails `pnpm boundaries` with `no-cross-context-export`; one run recorded in the pull request, the probe not committed.
- [ ] 2.2 Serialise Markdown (design D2).
  - Headings for roots, a nested list for the rest, notes as paragraphs, the escaping rule, an empty title, a line break in a title, LF and one trailing newline. Colours leave no trace.
  - Verify (unit): in the node environment, without a DOM:
    - the reading-plan map of `map-export` "Text formats carry every node in tree order", byte for byte;
    - each scenario of `map-export` "Markdown output" as its own case, among them a single root, a root note of two lines, a noted item with children, a note on the last item before a floating root and on the last item of the file, escaped note lines, a blank line in an item's and in a root's note, CR LF and a lone CR, an empty note, an empty title, `&lt;`, the leading markers and the same characters elsewhere;
    - a collapsed subtree is written, floating roots follow the primary tree in `roots` order, and a colour changes no byte;
    - no byte order mark, no carriage return, exactly one trailing line feed, and the same bytes on a second run.
- [ ] 2.3 Serialise OPML (design D2).
  - OPML 2.0 with `_note`, the escapes, `&#10;`, forbidden characters dropped, no date. Colours leave no trace.
  - Verify (unit): in the node environment, without a DOM:
    - the reading-plan map byte for byte; read by an XML parser it gives the head title, the `text` values in document order and the `_note` of `《活着》`;
    - each scenario of `map-export` "OPML output" as its own case: the escaped map title, `&#10;` and `&#9;` in a title, CR LF and a lone CR in a note, an empty note, leaf and parent outlines, forbidden characters dropped, no date in the head;
    - a collapsed subtree is written, floating roots follow the primary tree in `roots` order, and a colour changes no byte;
    - no byte order mark, no carriage return, exactly one trailing line feed, and the same bytes on a second run.
- [ ] 2.4 Add the 导出 menu with Markdown and OPML (design D6).
  - `exportFileName(title, ext)` in the export domain: the replaced characters, the cut to 100 code points, the `mindsprout` fallback.
  - A download helper in `src/components/` (a `Blob` and an `<a download>`) with the types of design D6.
  - The 导出 menu button in the header slot, with the items `Markdown` and `OPML`; disabled while any AI session runs; exports the in-memory map, saved or not. A failure raises `导出失败，请重试` at level `error` and downloads nothing.
  - Verify (unit): every scenario of `map-export` "Export files have fixed names and types" for the name: the reserved characters, a tab, U+007F, U+0085 and U+009F, the kept neighbours (a space, `~`, U+00A0), 120 letters, 120 characters outside the Basic Multilingual Plane cut by code points, a replaced character inside the cut, the empty title and `???`.
  - Verify (unit, jsdom):
    - the two items; the button's place after the AI status place and before 对话 and the session menu;
    - disabled during each session kind and enabled once it ends;
    - the failure notice with `data-level="error"` and no download; nothing shown on success;
    - an export dispatches no TreeOp and leaves the undo history as it was;
    - the downloaded `Blob` has the type of its format and is UTF-8 without a byte order mark.
  - Verify (e2e): each item downloads `<title>.md` or `<title>.opml` with the expected type whose content matches the map, including a rename exported while the save status reads 保存中…; an export sends no request; a library row has no control named 导出; evidence.
  - Verify (contract): `pnpm test:contract` passes with the snapshot unchanged, so `schemas/openapi.yaml` gains no export route. That the pull request adds no file under `src/app/api/` is review-only.

Suggested fixture level: compact - pure functions with snapshots and one header control.
Minimal mergeable slice: 2.1 - the read model and its conversion merge alone; 2.2 and 2.3 follow in either order and 2.4 puts them in front of the user.

## 3. Export: images

- [ ] 3.1 Add the export palette variables (design D4).
  - `src/app/globals.css`: `--export-background`, `--export-foreground`, `--export-border`, `--export-edge` and six `--export-node-<colour>`, hex, on `:root`, overridden by no theme. The light theme's six node tokens refer to the `--export-node-*` variables.
  - Verify (unit): a test over the stylesheet finds the ten variables as hex on `:root` and nowhere else, `--export-background` as white, no rule of the dark theme setting any of them, and each light node token as a reference with no colour value of its own.
  - Verify (e2e): the swatch-matches-node scenario of `canvas-editing` passes in both themes; evidence.
- [ ] 3.2 Wrap titles and lay out the image (design D3).
  - `wrapTitle(text, measure, maxWidth)`: breaks between words, between characters where there are no spaces, and inside a word wider than the line. An empty title has no line.
  - Node sizes from the wrapped lines; positions from the forest layout function with no node collapsed, re-exported through `src/contexts/export/acl/map.ts`; floating roots at their stored positions; the 24 px margin.
  - Verify (unit, fixed-width `measure`):
    - each scenario of `map-export` "Image titles wrap at 256 px": a short title; six ten-letter words on three lines of 210 px, none starting or ending with a space; a line break as a space and as a wrap point; 30 characters without a space; a 60-letter word; a root measured at weight 600 beside its child at normal weight; an empty title with no line;
    - the size formula for one line, for two lines and at its minimum, for an empty title and for a 10 px one;
    - a collapsed subtree is laid out; a three-line node clears its next sibling and its child starts to its right;
    - a floating root stored 200 px further right moves its whole subtree 200 px; one stored inside the box of a primary-tree node is not moved;
    - the bounding box plus 24 px on each side.
- [ ] 3.3 Serialise the SVG (design D4).
  - Background, edges, node boxes and wrapped text from a palette argument; one `<text>` per node, an empty title's without a `<tspan>`; roots at weight 600; text escaped; nothing else drawn.
  - The edge's control points are fixed here against the canvas's default edge and pinned by the snapshot (design "Not yet specified").
  - Verify (unit, test palette): in the node environment, without a DOM:
    - a byte-stable snapshot; the element counts of `map-export` "Element counts"; one `<tspan>` per line; an empty title keeps its `<text>`, which holds no `<tspan>`;
    - a single node's declared size of 172 × 80 px and its 24 px offset; an edge from the middle of the parent's right side to the middle of the child's left side as one cubic curve;
    - the `<text>` of the primary root and of a floating root at weight 600 and a child's not; `A & B <C>` escaped and read back by an XML parser;
    - no `foreignObject`, `script`, `href`, `url(` or `var(`;
    - a coloured node takes its palette value and an uncoloured one the palette's background; the SVG holds the palette's values and no other colour;
    - a note, a collapse and a selection change no byte, and a collapsed map gives the bytes of the expanded one;
    - `grep html-to-image package.json` prints nothing.
- [ ] 3.4 Add `SVG 图片` to the 导出 menu (design D3, D4, D6).
  - The browser adapter: `measure` backed by a canvas 2D context set to the export font, and the palette read from the document's export variables.
  - README Known Limitations gains the SVG font limit.
  - Verify (unit, jsdom): the adapter sets the export font on its canvas context and passes the palette and `measure` to the serialiser; the palette is read from the document when the export runs, so a changed `--export-node-red` is the value handed over; a failure raises the notice and downloads nothing.
  - Verify (e2e): the item downloads `<title>.svg` of type `image/svg+xml`; the file parses, holds one text per node of a map with a collapsed subtree and a floating root, and holds no `foreignObject`; it has the same bytes after the canvas was zoomed to 50% and panned away, and in the dark theme, where a `blue` node is filled with the value of `--export-node-blue` and the background with that of `--export-background`; evidence of the file opened in the browser.
  - Verify: the README entry states the three points of `map-export` "The SVG font limitation is published"; `pnpm docs:check` passes. That no colour literal entered a `.ts` or `.tsx` file of the export context or the adapter, tests aside, is review-only.
- [ ] 3.5 Add `PNG 图片` to the 导出 menu (design D5, D6).
  - `pngScale(width, height)`, the rounded-down bitmap sides and the rasteriser: the SVG as an image on a canvas at that scale; no bitmap is a failed export. The menu's item order becomes `PNG 图片`, `SVG 图片`, `Markdown`, `OPML`.
  - Verify (unit): the scale and the bitmap sides of every size in `map-export` "The PNG is rasterised from the SVG at scale 2 within the canvas limits": 1 000 × 600, 8 192 × 8 192, 10 000 × 3 000, 20 000 × 1 000, 1 000 × 20 000, 30 000 × 30 000, 8 193 × 100 (199 px high, not 200) and 100 000 × 4 (1 px high).
  - Verify (unit, jsdom): the menu holds exactly the four items in order; a rasteriser that yields no bitmap raises the notice and downloads nothing.
  - Verify (e2e): the item downloads `<title>.png` of type `image/png` with the PNG signature and twice the SVG's pixel size for a small map; the four exports one after another send no request; after a PNG export a collapsed node is still collapsed and the map and the undo history are unchanged; evidence.

Suggested fixture level: expanded - geometry, a serialiser and a browser adapter whose output is checked structurally.
Minimal mergeable slice: 3.1 - the palette variables merge alone with the canvas unchanged; 3.2 and 3.3 are pure and follow; 3.4 and 3.5 each add one menu item.

## 4. Shortcuts

- [ ] 4.1 Toggle collapse with Ctrl/Cmd+. (design D13).
  - One more case in the canvas key handlers, doing what the collapse control does; the hint `Ctrl/Cmd+.` on the menu's collapse item.
  - Verify (unit, jsdom):
    - collapse and expand, each as one undo step with the selection unchanged;
    - inert with no selection, several nodes, a node without children, a locked tree, focus in the message input or in the note text area, an inline title edit, an open menu, an open dialog and during composition;
    - the hint shows on 折叠子节点 and on 展开子节点 and is part of neither accessible name; the menu keeps its ten items in their order.
  - Verify (e2e): the shortcut collapses and expands a node and the menu shows the hint.
- [ ] 4.2 Edit the note with Shift+Enter (design D13).
  - One more case in the canvas key handlers, activating 编辑备注 at every width; inert while tree editing is locked; the hint `Shift+Enter` on 编辑备注.
  - Verify (unit, jsdom):
    - focus lands in the note text area with the selection, the map and the undo history unchanged, no node created and no Grow request sent; a note typed after it is one undo step;
    - inert with no selection or several nodes and in every state 4.1 lists, at 1280 px and at 390 px;
    - Shift+Enter with the focus in the note text area or in the message input stays in that field, in the panel at 1280 px and in the drawer at 390 px;
    - Enter alone still creates a sibling and Ctrl/Cmd+Enter still starts 展开, neither focusing a note field;
    - the hint shows on 编辑备注 and is not part of its accessible name.
  - Verify (e2e): at desktop width the note text area is focused; at 390 px the note drawer opens with the focus in its note field.
- [ ] 4.3 Toggle the chat panel with Ctrl/Cmd+/ (design D13).
  - An editor-level key handler: works with focus on the canvas, in the header and anywhere in the chat panel; matches `/` with Ctrl or Cmd, without Alt, with any Shift state; activates the 对话 button or the 关闭对话 control, below 640 px the overflow entry 对话 without opening the overflow menu; works during an AI session; closing puts the focus on the canvas.
  - Verify (unit, jsdom):
    - open and close from each place; Ctrl and Cmd each; a Shift+`/` layout; inert with Alt held and with no modifier;
    - inert in the note text area, in both modes of the topic form, during an inline title edit, under an open context menu, under the open overflow menu at 390 px, under the import dialog and the 清空对话 confirmation, and during composition on the canvas and in the message input;
    - works during a Chat and during a Grow session: the session keeps running, Stop stays visible and the tree changes only by streamed ops;
    - at 390 px: inert with the focus in the note drawer's field; from the header row it opens the chat drawer in the note drawer's place;
    - apart from this key, the message input's keys act as before.
  - Verify (e2e): the shortcut opens the panel from the canvas and closes it from the message input with the focus back on the canvas, at desktop width and at 390 px.
  - Verify (e2e): `e2e/topic-generation.spec.ts`, `e2e/node-grow.spec.ts`, `e2e/text-import.spec.ts` and `e2e/chat-panel.spec.ts` pass unchanged, and so do the session-lock unit tests: the four session-lock requirements this change rewords (`topic-generation`, `node-grow`, `text-import`, `chat-panel`) still refuse every tree edit.
  - PRD §4 lists the three shortcuts; README Known Limitations drops the line that says chat has no shortcut.

Suggested fixture level: compact - three key cases over existing actions.
Minimal mergeable slice: 4.1 - each shortcut merges alone.

## 5. Empty states

- [ ] 5.1 Guide the empty library (design D14).
  - The heading, the sentence and 新建导图 as the primary button, shown only when the list is loaded and empty.
  - Verify (unit, jsdom): the guide with no maps, with exactly one 新建导图 button in the primary variant and no other control; absent with one map, while loading and on a failed read; shown once the last map is deleted.
  - Verify (e2e): a new account sees the guide, with no dialog or overlay over the page, and its button creates a map; the guide shows again after a reload, and showing it adds no storage key and no cookie; evidence.
- [ ] 5.2 Guide the empty canvas (design D14).
  - `开始方式` and its three lines beside the topic form while the map is empty; with AI not configured, the manual line and the link 去模型设置 only.
  - Verify (unit, jsdom):
    - both variants, switched as soon as the store's `aiUnavailable` flag is set, by the status answer or by a request answered `ai-unavailable`;
    - the unavailable variant holds the link to `/settings` and no `AI 未配置` text of its own; the lines are text, and the link is the guide's only control;
    - absent on a map with a child or a floating node; back with the form after an undo empties the map; shown until the first op of a generation and gone after it.
  - Verify (e2e): the guide shows on a new map and leaves when a child is added; on an empty map it shows again after a reload and adds no storage key and no cookie; evidence.
- [ ] 5.3 Offer example prompts in the empty chat panel (design D14).
  - `可以这样问：` and the three buttons when the newest page is loaded and empty and no turn is pending; a button replaces the message input's text, focuses it and sends nothing, and is disabled whenever the input is.
  - Verify (unit, jsdom):
    - the guide; a button's effect on an empty input and on one that holds a draft;
    - absent with an entry, during a pending turn, while loading, after a failed read and with AI not configured;
    - back after 清空对话 and after a first turn that failed with nothing arrived;
    - the buttons are disabled during another AI session and enabled once it ends; the guide holds no control but the three buttons.
  - Verify (e2e): on a map without history a button fills the input, nothing is sent, and the guide is gone after one turn; on another map without history it shows again after a reload and adds no storage key and no cookie; a new account that opens the library, a new map and its chat panel meets no dialog, overlay or highlight beyond the three guides; evidence.

Suggested fixture level: compact - static guidance on three existing screens.
Minimal mergeable slice: 5.1 - each guide merges alone.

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
  - Verify (unit):
    - the frame for a truncated and an untruncated run of each kind, with `truncated` its only field: 9 children offered to expand give 7 and `true`, 12 offered to an import parent give 10 and `true`;
    - an `error` frame after a dropped node carries no `truncated`; a retried request reports its completing attempt; Chat's `done` is unchanged;
    - the parser reads the flag; the three routes' other tests pass unchanged.
  - Verify (contract): `pnpm test:contract` with the updated snapshot, which describes the `done` data of the three routes as the required boolean `truncated` and nothing else; `pnpm smoke`.
- [ ] 6.4 Show the truncation notice (design D11).
  - A Generate, Grow or Import session that ends with `done` and `truncated` raises `AI 输出超出上限，超出的部分未加入导图` at level `info`; an error or a stop raises none; `精简完成：没有可精简的内容` wins.
  - Verify (unit, fake `AiSource`): each session kind raises it once, at level `info` and without an action; `truncated: false`, an error after applied ops, a stop and the empty condense do not; Chat never raises it, in the panel or as an editor notice.
  - Verify (e2e): the topic `mock:over-cap` ends with the notice, which shows that the route's `done` carried `truncated: true` and that the mock's attempt reported it; the map holds the capped number of children; the same topic stopped after its first op shows no notice.
- [ ] 6.5 Add `GET /api/ai/status` (design D11).
  - 200 `{ "available": <boolean> }` for a signed-in user, 401 otherwise; false exactly for `ai-unavailable`; no provider call. `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory follow.
  - Verify (unit): each resolution outcome: a platform provider, the mock, a user configuration without a platform provider, nothing configured, and a key that cannot be decrypted and a removed secret both answering true; no provider and no user endpoint is called; 401 without a session and with a stale Session binding.
  - Verify (contract): the snapshot; the smoke entries for 200 and 401; the inventory lists `/api/ai/status` as covered by `smoke/api.hurl`; `pnpm test:guardrails`.
- [ ] 6.6 Ask for the AI status when the editor opens a map (design D11).
  - A port and its browser adapter; the editor store sets `aiUnavailable` from a negative answer once per opened map. A positive answer and a failed request change nothing: neither clears a flag an AI request set, raises a notice or is retried.
  - README Known Limitations: the AI line no longer says the first submission answers 503 before `AI 未配置` shows.
  - Verify (unit, fake port):
    - one request per opened map; an available answer changes nothing; an unavailable answer sets the flag and raises no notice;
    - a network failure, a 500, a 401 and a malformed 200 body change nothing, raise no notice, the session-expiry notice included, and are not retried; an `ai-unavailable` answer to a later AI request still sets the flag;
    - an available answer that arrives after a Grow request set the flag does not clear it; the request starts no AI session and locks nothing.
  - Verify (unit, jsdom): with the flag set by the status answer, the node menu disables `AI 生长` and 导入文本… with the reason `AI 未配置`, Ctrl/Cmd+Enter sends nothing, and no `…失败：AI 未配置` notice is raised in the panel or the editor.
  - Verify (e2e): with the status answer stubbed to unavailable in the browser, the topic form and the chat panel show `AI 未配置` before any request, on a new map and on a populated one; with the answer held back, the map renders, Tab adds a child and the form offers Generate, and the form shows `AI 未配置` once the answer arrives; evidence.

Suggested fixture level: expanded - a streamed contract change across server, snapshot and client, and a new route.
Minimal mergeable slice: 6.1 - the flag merges alone; 6.5 is independent of it.

## 7. Version history

- [ ] 7.1 Add the `map_versions` table (design D7).
  - Migration `0007_map_versions.sql`: the columns, the composite foreign key with cascade, the index, row-level security enabled and forced with the owner policy, the grants.
  - `docs/engineering/database.md` gains the migration's line; TECH §3 and `CONTEXT.md` name versions among what the account context persists; `openspec/glossary.md` gains the term.
  - Verify (integration):
    - the schema; row-level security enabled and forced, with the policy expression; `select`, `insert` and `delete` granted, and neither `update` nor ownership;
    - an update of a version by the application role is refused; a query without a user identity sees no rows and its insert is refused;
    - map deletion removes its versions, and a map saved again under the same id starts with none; another user's versions of the same map id are invisible.
- [ ] 7.2 Store a version on save (design D7).
  - `put` locks the stored row, applies the three conditions, writes the version with its node count and trims to the newest 20, all in its transaction.
  - Verify (integration):
    - the first save stores none; a changed save with no version stores the overwritten roots, not the incoming ones, with a node count over every root, collapsed descendants and floating roots included;
    - a changed save 9 minutes after the newest version stores none and one at exactly 10 minutes stores one; the condition reads the version with the highest id, whatever its creation time;
    - a title-only save, an unchanged save and a save that differs only in key order store none; a stored row of schema version 2 stores none;
    - two concurrent changed saves store one version, of the roots before both;
    - the 21st version deletes the oldest and leaves another map's 20 alone; a version 90 days old stays;
    - a save refused with 400 `invalid-map` stores none; a failing version insert leaves the map unchanged and the route answers 500;
    - a save that stores a version answers 204 as before: the route's existing tests and smoke entries pass unchanged.
- [ ] 7.3 List and restore versions in the store (design D7, D8).
  - A versions port in `src/contexts/map/domain/` with `list(mapId)` and `restore(mapId, versionId)`, implemented in the account context.
  - Restore in one transaction: lock, store the current roots as a version regardless of the 10-minute rule, replace the roots, set `updatedAt`, trim.
  - Verify (integration):
    - the list's order by id, whatever the creation times, its shape without `roots`, its bound of 20 and an empty list;
    - a restore returns roots that deep-equal the stored ones, a floating root with a collapsed, coloured child that carries a note included; restoring the version a save stored brings the overwritten roots back;
    - the current roots become a version whatever the newest version's age, also when they equal the restored ones; restoring the newest version takes a restore back;
    - the title is unchanged; `updatedAt` is the server's time, which puts the map first in the map list;
    - an unknown version, a version id beyond the id range, a version of another map and another user's map restore nothing; a map of schema version 2 is not restored;
    - restoring the oldest of 20 keeps its content and drops it from the list; a failing step leaves the map and its versions unchanged;
    - a save invoked during a held restore takes effect after it and stores no version; a changed save one minute after a restore stores none.
- [ ] 7.4 Add the version routes (design D8).
  - `GET /api/maps/{id}/versions` and `POST /api/maps/{id}/versions/{versionId}/restore` with the check order and answers of design D8. `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory follow.
  - Verify (unit):
    - each status of each route in its check order: 401 without a session and with a stale Session binding, before 404 and before 415; 415 before 404;
    - 404 for a map not owned, an unknown version, a non-decimal and an out-of-range version id and a version of another map, none of them changing a map or a version;
    - the restore does not inspect its body: `{ "roots": [] }` and `not json` restore as `{}` does;
    - a map of schema version 2 answers the 409 that `GET /api/maps/{id}` gives; a store failure answers 500 `internal`;
    - the list returns only `id`, `createdAt` and `nodeCount`; the restore answers the body of `GET /api/maps/{id}`.
  - Verify (contract): the snapshot with every answer `map-versions` "Version routes published contract matches" lists; smoke entries for the list, a restore, 401 and 404; the inventory lists both routes as covered by `smoke/api.hurl`; `pnpm test:guardrails`.
- [ ] 7.5 Load and restore versions in the editor store (design D8).
  - The browser adapter of the port. The store's restore action: flush a pending save and wait; stop when it fails; post; then replace the document, clear the history and the selection, set the save status to saved without sending a save and raise `已恢复到 <time> 的版本` at level `info`. The restore goes through the in-session operation queue and account binding. A failure changes nothing and is reported to the dialog; a 401 closes the dialog and raises the session-expiry notice.
  - Verify (unit, fake ports):
    - the sequence; a pending save settles before the restore is posted; a failed flush posts nothing and shows the save failure as usual;
    - the restore waits for an earlier operation of the session queue and carries the invoking account's Session binding, also after another account signed in;
    - on success the document carries the answer's `updatedAt`, no save is sent, the undo and redo history are empty and nothing is selected;
    - a restore that fails with 500, with 404 or without a response changes nothing: the document, the undo and redo history and the selection stay, and no editor notice is raised;
    - a restore answered 401 changes nothing, closes the dialog and raises the session-expiry notice, not the failure text;
    - the title and the chat state are untouched.
- [ ] 7.6 Add the 版本 button and the 版本历史 dialog (design D8).
  - The button in the header slot after 导出, disabled while any AI session runs. The dialog on the shared dialog: reads on each opening, the loading presentation, `正在读取版本…`, `读取版本失败` with 重试, the row text and each row's accessible name, the empty text, the shared confirmation with its sentence and 恢复 and 取消, and `恢复失败，请重试` as an alert above the list. A restore answered 401 closes the dialog, so the session-expiry notice and its 重新登录 link can be reached.
  - Verify (unit, jsdom):
    - the button after 导出 and before 对话, disabled during each session kind and enabled once it ends;
    - each state of the dialog: loading; rows in the route's order with the formatted time, not the ISO string; each 恢复 named by its own row's time and the row's only control; the empty text; a failed read with 重试, a 401 included and without the session-expiry notice;
    - the dialog is modal; each opening reads again; closing it restores nothing;
    - the confirmation's sentence and its two buttons; 取消 and Escape send nothing and keep the list;
    - a failed flush keeps the dialog open with 保存失败 in the header;
    - `恢复失败，请重试` with `role="alert"` above the list; still shown while the next confirmation is open, gone once it is confirmed, and gone after the dialog is closed and opened again;
    - a restore answered 401 closes the dialog and shows the session-expiry notice with its 重新登录 link and no `恢复失败，请重试`.
  - Verify (e2e): edit and save, wait out the rule with a version seeded 10 minutes back, edit and save again, open the dialog, restore, and the canvas shows the earlier content with 已保存, nothing selected, the `info` notice, an empty undo history and the unchanged link, title and chat turns; the restore is the only request sent after the confirmation; a reload shows the restored content; evidence.
- [ ] 7.7 Put 导出 and 版本 in the overflow menu below 640 px (design D6, D8).
  - Both become entries of the narrow header's overflow menu, after every entry it already has, 导出 and then 版本; 导出 opens the same four items; both keep their disabled rule.
  - Verify (unit, jsdom): the last two entries are 导出 and then 版本, for a regular user and for the administrator; the submenu holds the four items in order and no other; during a session both entries are disabled and 导出 opens no submenu, and both are enabled once it ends.
  - Verify (e2e): at 390 px the header row holds neither button, both are reachable from the overflow menu, an OPML export downloads `<title>.opml` and the dialog opens; the header stays one row; evidence.

Suggested fixture level: expanded - a migration, a transaction rule with timing, two routes and a dialog.
Minimal mergeable slice: 7.1 - the table merges alone; 7.2 then keeps versions before anything reads them.

## 8. Chat history pages

Between 8.1 and 8.3 the panel shows only the newest 50 turns of a longer history; the three land in order and nothing is released between them.

- [ ] 8.1 Page the history read (design D9).
  - The store reads 50 turns and the dividers among them, newest page or the page before an entry, and says whether an older turn exists. The route answers `{ entries, hasMore }`, takes `?before=`, and answers 400 `invalid-cursor` for an empty or non-decimal value, checked after the session and before the map. `schemas/openapi.yaml`, its snapshot and `smoke/api.hurl` follow. The browser adapter keeps parsing `entries`.
  - Verify (integration):
    - 0, 50, 51 and 120 turns; reading page after page returns every entry once;
    - a divider among a page's turns is included and not counted; a divider between two pages is on the newer page; a divider after the newest turn is on the newest page;
    - `before` at a page boundary; a `before` beyond every id and `before=0` bound the page and are no error;
    - the model-side history of 120 turns is unchanged; after a clear the newest page is empty with `hasMore` false.
  - Verify (unit): the route's statuses in their order: 401 before 400; 400 `invalid-cursor` for `abc`, `-1`, `1.5` and an empty value, before 404; the clear route's tests pass with the read after a clear answering `{ "entries": [], "hasMore": false }`.
  - Verify (contract): the snapshot with the `before` parameter, `hasMore` and the 400; smoke entries for the newest page with its `hasMore`, an older page and 400, beside the existing 401, 204 and 404.
- [ ] 8.2 Load older pages in the editor store (design D9).
  - The port's `list(mapId, before?)` returns the entries and `hasMore`. The store keeps `hasMore`, loads the next older page above the entries it has, drops an answer that arrives after the panel closed, the history was cleared or another map opened, and records a failed read. Reopening the panel sends no request and keeps the loaded entries.
  - Verify (unit, fake port):
    - the first page, read without `before`; an older page read with `before` set to the id of the oldest listed entry, a divider's included, and prepended; `hasMore` turning false; a clear resets `hasMore`;
    - a failure is recorded, leaves the list and retries with the same `before`; a 401 raises the session-expiry notice and records no failure;
    - an answer or a failure that arrives after the panel closed, the history was cleared or another map opened is dropped, and after the panel is reopened no read counts as in flight, so the button is enabled;
    - turns settled since the read stay at the end; a summary stored in this visit adds no divider when an older page loads;
    - reopening after an older page, after a settled turn and after every page sends no read and keeps the list and `hasMore`; after a failed first read reopening reads again; another map forgets the history.
- [ ] 8.3 Add 加载更早 to the chat panel (design D9).
  - The button above the oldest entry while `hasMore`; `正在加载…` and disabled during the read; disabled while a turn is pending or the history is being cleared; the entry being read keeps its place on screen; `读取更早的对话失败，请重试` inside the panel on failure, with the lifetime of design D9; usable during a Generate, Grow or Import session.
  - Verify (unit, jsdom):
    - each state of the button: absent before the newest page is loaded, when `hasMore` is false and after a clear; above a divider when that is the oldest entry; `正在加载…` and disabled during the read; disabled under its own label while a turn is pending and while a clear is in flight, and enabled again when the clear fails; enabled during a Grow session;
    - the failure text above the message input, with no control and not as an editor notice; gone on the next activation, when the panel closes and after a successful clear; kept after a sent message and after a failed clear; a 401 shows the session-expiry notice and no failure text;
    - the panel's existing list tests pass unchanged.
  - Verify (e2e): a map seeded with 60 turns shows 50 and the button; activating it shows all 60, keeps the entry in view at its distance from the top with the list not at its end, and removes the button; the scroll scenarios of `e2e/chat-panel.spec.ts` pass unchanged; evidence.

Suggested fixture level: expanded - a paged query with boundary cases, a contract change and a scroll-anchored control.
Minimal mergeable slice: 8.1 - the server pages alone while the panel keeps reading the newest page.

## 9. Account

- [ ] 9.1 Require 6 characters when a password is set by registration (design D10).
  - Registration rejects a password shorter than 6 with 400 `invalid-input`; sign-in keeps 1–256. The rule is one function shared with the password change (9.4): whichever of the two lands first adds it and the other reuses it. `schemas/openapi.yaml` states the bound; fixtures that register with a shorter password change their password.
  - Verify (unit): registration refuses 5 characters and accepts 6, 256 and `😀😀😀`; its other bounds answer 400 as before; sign-in accepts 1 and 256 characters and answers 400 for an empty and a 257-character password; an account with a 2-character password still signs in; the existing registration tests (taken username, exact usernames, hashed password) pass.
  - Verify (contract): the snapshot; a smoke entry for the 400.
- [ ] 9.2 Ask for the password twice on the registration form (design D10).
  - The 确认密码 field; `密码至少 6 位` beside 密码, else `两次输入的密码不一致` beside 确认密码, both before sending; the confirmation is not sent.
  - Verify (unit, jsdom): each message beside its field and their order: a short password with a mismatch shows only the first, and after the password is fixed only the second, neither sending a request; a matching pair sends one request with `username` and `password` only; the sign-in form has no 确认密码 field, checks no length and sends a 3-character password.
  - Verify (e2e): a mismatch and a short password stay on the form; a valid pair registers and lands on `/` signed in; evidence.
- [ ] 9.3 Name the admin with `ADMIN_USERNAME` (design D10).
  - The optional key in `src/shared/env.ts`. Registration makes an account admin only when its username equals the key and no admin exists; the lock and the unique index stay.
  - The Playwright verification server sets the key to `e2e-admin`, so `e2e/global-setup.ts` keeps its assertion that the first account is admin. `smoke/api.hurl` needs no key and asserts that the account it registers is not the admin. `.env.example` documents the key; `docs/engineering/database.md` replaces "register the owner first" with the key and gives the promotion statement for an account registered earlier.
  - Verify (unit): the key's validation: set, unset, empty and 65 characters.
  - Verify (integration):
    - the named account becomes admin, as the first registrant and after another one; another first registrant does not; `Owner` and `owner` followed by a space do not;
    - unset or empty, nobody does; with an admin present the named account does not; an existing admin stays with the key unset or changed; setting the key promotes no account already registered;
    - racing registrations, of `owner` with `alice` and of `owner` twice, leave exactly one admin;
    - the statement `database.md` gives, run as the migration role, promotes an account when no admin exists, and `users_single_admin` refuses a second admin;
    - the Playwright server's environment sets the key to `e2e-admin`.
  - Verify (contract): `pnpm smoke` passes against a server without the key and asserts `isAdmin` false on its registration.
  - Verify (e2e): `e2e/account-admin.spec.ts` passes unchanged; `e2e/global-setup.ts` gets `isAdmin` true for `e2e-admin`. One run with the key removed from the server's environment fails in the setup; it is recorded in the pull request and not committed.
  - Verify: `.env.example` names the key and what it does; `database.md` gives the statement and says to run it as the migration role; `pnpm docs:check` passes.
- [ ] 9.4 Change one's own password in the account context (design D10).
  - A use case that checks the new password's rule, verifies the current password, and calls a repository method that swaps the hash only if it is unchanged and deletes every other session of the account in one transaction.
  - Verify (unit): a short new password; a wrong current password; a current password shorter than 6 that verifies; a new password equal to the current one; success.
  - Verify (integration):
    - the other sessions are gone and the requesting one works; another account's session stays; the old password no longer signs in and the new one does;
    - a wrong current password changes no hash and ends no session;
    - a hash changed in between by an admin reset answers `invalid-credentials` and changes nothing: the reset's temporary password signs in and the new password does not;
    - a transaction that fails after the swap leaves the old hash and every session;
    - an admin reset after a self-service change ends every session of the account, and its temporary password signs in.
- [ ] 9.5 Add `POST /api/auth/password` (design D10).
  - The check order and answers of design D10 and `account-password`: 401, 415, 413 `too-large` above 16384 bytes, 400, 403, then 204. `schemas/openapi.yaml`, its snapshot, `smoke/api.hurl` and the key-route inventory follow.
  - Verify (unit):
    - each status in order: 401 without a session or with a stale Session binding, before 415 and before 413; 415; 413; 400 before 403; 403; 204;
    - 413 for a declared and for a streamed overflow, before the body is parsed or a password verified; a body of exactly 16384 bytes and malformed UTF-8 answer 400;
    - 400 for a body that is not JSON, an array, a missing member, a number as `newPassword`, and a new password of 5 or of 257 characters; 6, 256 and `😀😀😀` answer 204;
    - a request that fails a check changes no hash and no session.
  - Verify (contract): the snapshot with 204, 400, 401, 403, 413 and 415; smoke entries for 204, 400, 401, 403 and 415; the inventory lists `/api/auth/password` as covered by `smoke/api.hurl`; `pnpm test:guardrails`.
- [ ] 9.6 Add the 修改密码 section to the settings page (design D10).
  - Below the provider form and outside it: 当前密码, 新密码, the button and the messages of design D10 at their places, the session-expiry message included; success empties both fields and a failure keeps them. The request carries the session binding.
  - Verify (unit, jsdom):
    - two fields, one button and no confirmation field, below the provider form;
    - each message at its place: `密码至少 6 位` with no request sent; 403 beside 当前密码; 401 under the section without navigating; 500, 400 and a network failure; the fields emptied on 204 and kept otherwise;
    - a new press replaces the message of the press before it, a success after a failure and a failure after a success;
    - one request with both values and the Session binding captured when the section mounts, sent empty when the cookie is absent; a section left open across an account switch sends the old binding and shows the session-expiry message;
    - the section works while the provider form is disabled, and its messages stay out of the form.
  - Verify (e2e): with two signed-in browser contexts of one account, a change in the first keeps it signed in and sends the second to `/login?next=%2F` on its next load of `/`; the new password signs in; after an admin reset the temporary password signs in to `/` with no redirect and no prompt, and the section replaces it; evidence.

Suggested fixture level: expanded - the account context and public authentication routes (Critical Paths) with session side effects.
Minimal mergeable slice: 9.1 - the rule merges alone; 9.3 and 9.4 are independent of it and of each other.

## 10. Interop check and close

- [ ] 10.1 (owner) Open the exports in Obsidian and XMind (design D16).
  - The owner exports one map with notes and a floating root, opens the Markdown file in Obsidian and imports the OPML file into XMind, and records the result in the Epic. This is a checklist item of the Epic, not an implementation issue. A defect found here amends design D2 and its task before 10.2.
- [ ] 10.2 Implement the decision records, close the docs and archive the change.
  - Move the four records to `decisions/implemented/`. PRD §8 M6 row and TECH §2 (no `html-to-image`), §3 and §8 state what shipped.
  - README Known Limitations. This task is the one home of `map-library` "Published canvas limitations"; no earlier task edits these entries. Remove `无导出`. Cut `密码修改与找回` down to recovery: a forgotten password is reset by the administrator only, and a forgotten administrator password cannot be recovered. Keep the six entries the requirement lists, concurrent editing among them, and the SVG font entry of 3.4.
  - After the archive, edit the lines a delta cannot change (design D15a): the Purpose line of `account-auth` and the sentence "There is no other way to change a password" in `account-admin` "Admin password reset".
  - Verify: the README's `## Known Limitations` holds the six entries, none stating that export is unsupported or that a user cannot change their own password; `pnpm decisions:check` and `pnpm docs:check` pass without a README exemption; `openspec validate --specs --strict` passes after `openspec archive m6-export-and-history --yes`, run after `m6-ui-foundation` has archived.

Suggested fixture level: none - one owner check and the closing documentation.
Minimal mergeable slice: atomic - 10.2 closes the change after every other task and the owner's check.

## Spec coverage

| Capability         | Requirement                                                                                         | Tasks                   |
| ------------------ | --------------------------------------------------------------------------------------------------- | ----------------------- |
| `account-auth`     | Sign-in accepts passwords shorter than the registration minimum                                     | 9.1, 9.2                |
| `account-auth`     | Open registration with a username and password                                                      | 9.1, 9.2                |
| `account-auth`     | First account becomes the single admin                                                              | 9.3                     |
| `account-password` | A signed-in user changes their own password                                                         | 9.4, 9.5                |
| `account-password` | Password change bodies are byte-bounded                                                             | 9.5                     |
| `account-password` | A password change swaps the hash and ends the account's other sessions                              | 9.4                     |
| `account-password` | The password route is registered in the API contract                                                | 9.5                     |
| `account-password` | The settings page has a 修改密码 section                                                            | 9.6                     |
| `account-password` | Self-service change exists beside the admin reset                                                   | 9.4, 9.6                |
| `ai-availability`  | AI status route                                                                                     | 6.5                     |
| `ai-availability`  | AI status published contract matches                                                                | 6.5                     |
| `ai-availability`  | The editor asks for the AI status once when it opens a map                                          | 6.6                     |
| `ai-availability`  | A negative status answer shows every AI 未配置 state before any AI request                          | 6.6                     |
| `ai-generate-api`  | Success streams op events and exactly one terminal event                                            | 6.3, 6.4                |
| `ai-grow-api`      | Grow streams op events and exactly one terminal event                                               | 6.3                     |
| `ai-import-api`    | Import streams op events and exactly one terminal event                                             | 6.3                     |
| `ai-provider`      | An attempt reports whether a cap dropped a node                                                     | 6.1, 6.3                |
| `ai-provider`      | The mock provider has one script that exceeds a cap                                                 | 6.2, 6.4                |
| `chat-history`     | The panel sees every turn and where summaries took over                                             | 8.1                     |
| `chat-history`     | History read route                                                                                  | 8.1                     |
| `chat-history`     | History routes published contract matches                                                           | 8.1                     |
| `chat-history`     | History clear route                                                                                 | 8.1                     |
| `chat-panel`       | 加载更早 loads the next older page                                                                  | 8.2, 8.3                |
| `chat-panel`       | 加载更早 shows when it is reading and when it cannot be used                                        | 8.3                     |
| `chat-panel`       | A failed older-page read is shown inside the panel                                                  | 8.2, 8.3                |
| `chat-panel`       | The stored history loads when the panel first opens for a map                                       | 8.2, 8.3                |
| `chat-panel`       | Chat shares the AI session lock                                                                     | 4.3                     |
| `chat-panel`       | The panel lists turns and summary dividers                                                          | 8.2, 8.3                |
| `chat-panel`       | The list follows the newest turn                                                                    | 8.3                     |
| `editor-shortcuts` | Ctrl/Cmd+/ opens and closes the chat panel                                                          | 4.3                     |
| `editor-shortcuts` | Ctrl/Cmd+/ matches the character whatever Shift is                                                  | 4.3                     |
| `editor-shortcuts` | Ctrl/Cmd+. collapses or expands the selected node                                                   | 4.1                     |
| `editor-shortcuts` | Shift+Enter edits the selected node's note                                                          | 4.2                     |
| `editor-shortcuts` | The shortcuts are inert during composition, under a menu or a modal dialog, and during a title edit | 4.1, 4.2, 4.3           |
| `editor-shortcuts` | The node menu shows the two shortcut hints                                                          | 4.1, 4.2                |
| `editor-shortcuts` | Existing keys keep their behaviour                                                                  | 4.2, 4.3                |
| `empty-states`     | The library with no maps shows a start guide                                                        | 5.1                     |
| `empty-states`     | The empty canvas shows a start guide beside the topic form                                          | 5.2                     |
| `empty-states`     | The chat panel with no history suggests three messages                                              | 5.3                     |
| `empty-states`     | Guides are static and cannot be dismissed                                                           | 5.1, 5.2, 5.3           |
| `map-export`       | Export runs in the browser from the editor's map                                                    | 2.4, 3.5                |
| `map-export`       | The 导出 menu offers four formats in a fixed order                                                  | 2.4, 3.4, 3.5           |
| `map-export`       | 导出 is an overflow menu entry below 640 px                                                         | 7.7                     |
| `map-export`       | 导出 is disabled during an AI session                                                               | 2.4, 7.7                |
| `map-export`       | Export files have fixed names and types                                                             | 2.4, 3.4, 3.5           |
| `map-export`       | A failed export raises a notice and a successful one shows nothing                                  | 2.4, 3.4, 3.5           |
| `map-export`       | Text formats carry every node in tree order                                                         | 2.1, 2.2, 2.3, 2.4      |
| `map-export`       | Markdown output                                                                                     | 2.2                     |
| `map-export`       | OPML output                                                                                         | 2.3                     |
| `map-export`       | Images show the whole map expanded                                                                  | 3.2, 3.3, 3.4           |
| `map-export`       | Image titles wrap at 256 px                                                                         | 3.2, 3.4                |
| `map-export`       | Image node sizes, positions and bounds                                                              | 3.2, 3.3                |
| `map-export`       | The SVG is written from a fixed set of elements                                                     | 3.3                     |
| `map-export`       | Image colours come from the export palette                                                          | 3.1, 3.3, 3.4           |
| `map-export`       | The SVG font limitation is published                                                                | 3.4                     |
| `map-export`       | The PNG is rasterised from the SVG at scale 2 within the canvas limits                              | 3.5                     |
| `map-export`       | The export context reaches the map context only through its ACL                                     | 2.1, 2.2, 2.3, 3.2, 3.3 |
| `map-library`      | Published canvas limitations                                                                        | 10.2                    |
| `map-persistence`  | Saves stamp updatedAt                                                                               | 7.3, 7.5                |
| `map-versions`     | Versions are stored per map and isolated per user by row-level security                             | 7.1                     |
| `map-versions`     | A version holds a map's roots and their node count                                                  | 7.2, 7.3                |
| `map-versions`     | A save stores the overwritten roots as a version                                                    | 7.2, 7.3                |
| `map-versions`     | A version holds the overwritten content, not the incoming one                                       | 7.2, 7.3                |
| `map-versions`     | A map keeps at most 20 versions                                                                     | 7.2, 7.3                |
| `map-versions`     | Saving keeps its API contract                                                                       | 7.2                     |
| `map-versions`     | Version list route                                                                                  | 7.3, 7.4                |
| `map-versions`     | Version restore route                                                                               | 7.3, 7.4                |
| `map-versions`     | A restore replaces the map's roots in one transaction                                               | 7.3                     |
| `map-versions`     | Version routes published contract matches                                                           | 7.4                     |
| `map-versions`     | The 版本 button opens the version history                                                           | 7.6, 7.7                |
| `map-versions`     | The 版本历史 dialog lists the map's versions                                                        | 7.6                     |
| `map-versions`     | 恢复 asks for confirmation                                                                          | 7.6                     |
| `map-versions`     | Restoring replaces the editor's document                                                            | 7.5, 7.6                |
| `map-versions`     | A failed restore changes nothing in the editor                                                      | 7.5, 7.6                |
| `node-grow`        | Generation and Grow share one session lock                                                          | 4.3                     |
| `notices`          | A truncated AI session raises an info notice                                                        | 6.4                     |
| `text-import`      | Import shares the AI session lock                                                                   | 4.3                     |
| `topic-generation` | Tree editing is locked while generating                                                             | 4.3                     |
