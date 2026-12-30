## MODIFIED Requirements

### Requirement: Image node sizes, positions and bounds

In an image, a node's box SHALL be as wide as its widest line plus the horizontal padding and as high as 20 px per line plus 12 px, and never smaller than the minimum width and the minimum height. The horizontal padding, the minimum width and the minimum height SHALL be the layout module's constants, read through the ACL as the maximum node width is; today they are 24 px, 48 px and 32 px, and the scenarios below use those values. The 20 px line height and the 12 px added to the height are the export's own.

Node positions SHALL come from the forest layout function the canvas uses (`canvas-layout` "Primary tree is laid out left-to-right automatically" and "Floating subtrees are laid out from their own position"). The ACL SHALL run it ("The export context reaches the map context only through its ACL"): given the map and these sizes keyed by node id, it lays the map out in the effective direction of the editor map at export time with those sizes and with every node treated as expanded, whatever its `collapsed` value, and returns the position of every node of the map keyed by the same node id. A floating root SHALL keep its stored position, which the layout function reads from the map. With every node expanded a floating tree can therefore overlap another tree, as it can on the canvas; the export SHALL NOT move a tree to avoid that.

The image SHALL be the bounding box of all node boxes plus 24 px on each side.

#### Scenario: One-line node

- **WHEN** a node's title is one line that measures 100 px
- **THEN** its box is 124 px wide and 32 px high

#### Scenario: Wrapped node

- **WHEN** a node's title is laid out on two lines, the wider of which measures 250 px
- **THEN** its box is 274 px wide and 52 px high

#### Scenario: Minimum size

- **WHEN** a node's title is empty, and another node's title is one line that measures 10 px
- **THEN** each box is 48 px wide and 32 px high

#### Scenario: A collapsed node's descendants are positioned

- **WHEN** the ACL lays out a map whose node `文学` is collapsed and has four descendants
- **THEN** the layout holds a position for `文学` and for each of the four, each under its node id, and the map handed in still has `文学` collapsed

#### Scenario: Image of a single node

- **WHEN** a map whose only node has a one-line title that measures 100 px is exported as `SVG 图片`
- **THEN** the SVG's declared size is 172 × 80 px, and the node's box is 24 px from its left edge and 24 px from its top edge

#### Scenario: Bounds of a larger map

- **WHEN** the node boxes of a map, laid out for the export, span 600 px horizontally and 240 px vertically
- **THEN** the image is 648 px wide and 288 px high

#### Scenario: Layout uses the export sizes

- **WHEN** in `LR` node A's title is laid out on three lines in the export, and A has a next sibling B and a child C
- **THEN** in the image the boxes of A and B do not overlap, and C's box starts to the right of A's box

#### Scenario: A floating root keeps its position

- **WHEN** a map is exported as `SVG 图片` with a floating root stored at (300, 200) and again with it stored at (500, 200)
- **THEN** relative to the primary root's box, every box of the floating subtree is 200 px further right in the second image and at the same height

#### Scenario: A floating tree may overlap another tree

- **WHEN** a floating root is stored at a position that lies inside the box of a node of the primary tree once every node is expanded, and the map is exported as `SVG 图片`
- **THEN** the image draws both nodes where the layout puts them, their boxes overlapping, and the floating root is not moved

#### Scenario: Both image formats use the unsaved direction

- **WHEN** the editor has just switched from `LR` to `BOTH` on a map with root children A, B and C, and collapsed B has a child D
- **THEN** even before autosave the SVG and its PNG show A and C on the right and B on the left, with D further left than B and all boxes within the bounds
- **AND** switching to `TB` puts A, B and C below the root in left-to-right order and D below B in both images

### Requirement: The SVG is written from a fixed set of elements

The SVG SHALL be written by the export's own serialiser as well-formed XML. It SHALL draw the map with these elements and no other drawing element:

- one `<rect>` as the background, covering the image, filled with the background colour;
- one `<path>` per edge, in the edge colour. The path SHALL be one cubic Bézier curve from the midpoint (sx, sy) of the parent box's facing side to the midpoint (tx, ty) of the child's facing side. Rightward edges use right to left and leftward edges use left to right, with control points (mx, sy) and (mx, ty) where `mx = (sx + tx) / 2`. Downward edges use bottom to top with control points (sx, my) and (tx, my) where `my = (sy + ty) / 2`.
- per node one `<rect rx="6">`, filled with the value of `--export-node-<colour>` for the node's colour or, for a node without a colour, with the value of `--export-background`, and outlined in the border colour;
- per node one `<text>` in the foreground colour, with one `<tspan>` per line of the title. Every node has exactly one `<text>`, a node with an empty title included: its `<text>` holds no `<tspan>`. The text names the font family of "Image titles wrap at the canvas's node width limit", and a root's text has weight 600.

The colours are those of "Image colours come from the export palette", each written as a hex value: the background is `--export-background`, the border `--export-border`, the edge `--export-edge` and the text `--export-foreground`. They are the same for every node; only the fill follows the node's colour.

The SVG SHALL NOT contain a `<foreignObject>`, a script, a reference to anything outside the file, or a CSS variable. Titles SHALL be escaped as XML.

The SVG SHALL NOT draw notes, the note indicator, the collapse control or the selection.

The package `html-to-image` SHALL NOT be a dependency.

#### Scenario: Element counts

- **WHEN** a map with the primary root, its two children and one floating root with one child, every title on one line, is exported as `SVG 图片`
- **THEN** the SVG holds six `<rect>` elements, of which five have `rx="6"`, three `<path>` elements, five `<text>` elements and five `<tspan>` elements

#### Scenario: One tspan per line

- **WHEN** a node's title is laid out on three lines
- **THEN** its `<text>` holds three `<tspan>` elements

#### Scenario: Empty title

- **WHEN** a map with one node whose title is empty and one node titled `甲` is exported as `SVG 图片`
- **THEN** the empty node's `<rect>` is 48 px wide and 32 px high, the SVG holds two `<text>` elements, one per node, and exactly one `<tspan>`, that of `甲`: the empty node's `<text>` holds none

#### Scenario: Edge end points

- **WHEN** a parent's box is at left 24, top 24 and is 124 × 32 px, and its child's box is at left 208, top 24 and is 124 × 32 px
- **THEN** the edge's path starts at (148, 40), ends at (208, 40), and is one cubic Bézier curve whose two control points are both (178, 40)

#### Scenario: Edge control points

- **WHEN** a parent's box is at left 24, top 24 and is 124 × 32 px, and its child's box is at left 208, top 100 and is 124 × 32 px
- **THEN** the edge's path starts at (148, 40), ends at (208, 116), and its control points are (178, 40) and then (178, 116)

#### Scenario: Node fills

- **WHEN** a map with one node coloured `red` and one node without a colour is exported as `SVG 图片`
- **THEN** the first node's `<rect>` is filled with the hex value of `--export-node-red`, and the second with the hex value of `--export-background`

#### Scenario: Roots are heavier

- **WHEN** a map with the primary root, one child and one floating root is exported as `SVG 图片`
- **THEN** the `<text>` of the primary root and of the floating root has weight 600, and the child's has not

#### Scenario: Nothing but plain SVG

- **WHEN** the markup of an exported SVG is inspected, the text of the titles aside
- **THEN** it parses as XML, has no `<foreignObject>` and no `<script>` element and no `href` attribute, and no attribute value or style holds `url(` or `var(`

#### Scenario: Title is escaped

- **WHEN** a node titled `A & B <C>` is exported as `SVG 图片`
- **THEN** the file holds `A &amp; B &lt;C&gt;`, and an XML parser reads the node's text as `A & B <C>`

#### Scenario: Notes, collapse and selection are not drawn

- **WHEN** a map is exported as `SVG 图片`, and again after one node was given a note, collapsed and selected
- **THEN** the two files have the same bytes

#### Scenario: No html-to-image

- **WHEN** `package.json` is inspected
- **THEN** it does not list `html-to-image`

#### Scenario: Leftward branch connector

- **WHEN** a leftward edge joins two 124 × 32 px boxes whose respective top-lefts are (208, 24) and (24, 100)
- **THEN** the curve runs from (208, 40) to (148, 116) through control points (178, 40) and (178, 116)

#### Scenario: Downward branch connector

- **WHEN** a downward edge joins two 124 × 32 px boxes whose respective top-lefts are (24, 24) and (208, 100)
- **THEN** the curve runs from (86, 56) to (270, 100) through control points (86, 78) and (270, 78)

## ADDED Requirements

### Requirement: Structural exports ignore the display direction

Changing only the layout SHALL leave the bytes of Markdown and OPML unchanged. Neither format SHALL regroup branches by visual side or emit layout metadata.

#### Scenario: Alternating siblings stay in sequence

- **WHEN** a root with children A, B, C, D is exported in `LR`, `TB` and `BOTH`
- **THEN** for each text format all three files are byte-identical and the sibling sequence in every file is A, B, C, D
