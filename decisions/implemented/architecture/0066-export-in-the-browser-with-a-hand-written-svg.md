---
id: 0066
title: Export runs in the browser with a hand-written SVG
kind: architecture
status: implemented
date: 2026-12-21
---

# Export runs in the browser with a hand-written SVG

## Problem

PRD §5 promises PNG, SVG, Markdown and OPML export, and a map cannot leave the product: `src/contexts/export/` holds only placeholders. TECH §2 names `html-to-image` for PNG and SVG. [Decision 0004](../../implemented/architecture/0004-mindmap-forest-with-primary-root.md) leaves export to decide how floating roots are included, with "primary tree first, floating subtrees appended" as the default until a later record says otherwise. The rules are `openspec/changes/archive/2026-12-27-m6-export-and-history` design D1–D6.

## Decision

- **Everything runs in the browser.** The editor exports its in-memory map, saved or not. There is no API route and no server code.
- **The export context owns the serialisers.** `src/contexts/export/domain/` holds pure functions over the context's own read model, one tree of `{ id, title, note, color, children }` per root. `src/contexts/export/acl/map.ts` is the only file of the context that imports the map context: it converts a `MindMap` into the read model, lays the map out with every node expanded, and re-exports the layout module's node geometry constants. A browser adapter in `src/components/` measures text, reads the palette, rasterises, downloads and composes an image export.
- **Floating roots follow the primary tree.** Every format carries the primary tree first, then each floating root in `roots` order. This confirms decision 0004's default.
- **Markdown and OPML carry every node, collapsed or not, with its note.** Output is UTF-8 without a byte order mark, LF line endings, one trailing newline, and byte-stable for the same map.
  - Markdown: each root is a heading, every other node a nested list item, a note a paragraph. One escaping rule for every title and note line makes it read as text, web addresses included.
  - OPML 2.0: one `<outline>` per node, the note in `_note`, the map title in the head, no date.
- **Images draw the whole map, every node expanded**, whatever the collapse state, zoom or pan. Titles wrap at the layout module's wrap width and the boxes are sized from that wrap.
  - SVG is written by hand: a background, one cubic Bézier path per edge, a rounded rectangle and a `<text>` per node. No `<foreignObject>`, no script, no external reference, no CSS variable.
  - PNG is rasterised from that SVG at scale 2, lowered by one formula so that neither side exceeds 16 384 px and the bitmap holds at most 16 777 216 pixels.
  - Colours come from an export palette defined once on `:root` and overridden by no theme, so an image is the same from the light and the dark theme, as [decision 0063](../../implemented/feature/0063-full-site-dark-mode-with-three-state-switch.md) leaves it.
- **What the formats leave out.** Colours leave no trace in Markdown or OPML. Images draw no notes, note indicator, collapse control or selection.
- **The 导出 menu.** 导出 in the editor header, with `PNG 图片`, `SVG 图片`, `Markdown` and `OPML`; below 640 px it is an entry of the overflow menu. It is disabled while any AI session runs. The file is `<map title>.<ext>`, with reserved and control characters replaced, cut to 100 code points, and `mindsprout` for an empty title. A failure raises `导出失败，请重试` and downloads nothing.
- **Not built**, each with the condition that revives it:

  | Not built                                                        | Revive when |
  | ---------------------------------------------------------------- | ----------- |
  | Export from a library row, copy as Markdown, an export API route | a user asks |
  | Web addresses written as links in Markdown                       | a user asks |

- **Amends TECH §2**: `html-to-image` is not used. It supersedes and amends no decision record.

## Alternatives considered

- **`html-to-image` (TECH §2):** rejected; its SVG is the page's HTML inside `<foreignObject>`, which image editors and other mind-map tools do not read.
- **Write a web address in Markdown unescaped:** rejected; under CommonMark alone, which the product's own renderer is, the address is no link, and its `*`, `_`, `[` and `` ` `` can start syntax. It would also need an address grammar that agrees with every renderer's.
- **Escape a short list of characters and publish the rest as a limitation:** rejected; a note that holds `~~~` would turn the rest of the file into code.
- **Try the PNG at scale 2 and halve it until a bitmap appears:** rejected; a canvas over the limit does not fail in one detectable way on every browser, so the retry cannot be relied on or tested without the device.
- **Export from a library row, copy as Markdown, an export API route, addresses as links:** not built; the revive conditions are above.

## Consequences

- The SVG is drawn with the viewer's fonts: on a machine whose fonts differ from the exporter's, a title can overrun its box. The PNG has no such limit. README states it.
- An image wraps titles with its own line breaks, which can differ from the canvas. The image is a document, not a screenshot.
- The PNG of a map larger than 2 048 × 2 048 px is below scale 2 on every browser, one formula giving one result everywhere. The SVG has no such bound.
- The raw `.md` shows a backslash before many punctuation characters; a rendered view shows the text as typed. A web address in it is text, not a link.
- Whether Obsidian reads the Markdown and XMind the OPML as written is the owner's check (design D16); a defect found there amends design D2 before this record is implemented.
- TECH §2's 导出 row is edited when this record is implemented.
