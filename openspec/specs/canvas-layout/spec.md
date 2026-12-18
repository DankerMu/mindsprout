# canvas-layout Specification

## Purpose

Automatic placement of the primary tree and floating subtrees on an infinite canvas, with collapse, pan and zoom, so users never position tree nodes by hand.

## Requirements

### Requirement: Primary tree is laid out left-to-right automatically

The primary root SHALL be placed at the canvas origin and its descendants to the right, siblings stacked vertically in child order, with no overlapping node boxes. Node sizes SHALL be measured from the rendered node and fed back to the layout; before the first measurement an estimate from the text length SHALL be used.

#### Scenario: Three-level tree renders without overlap

- **WHEN** a map with a root, two children and three grandchildren is opened
- **THEN** every node box is to the right of its parent, siblings do not overlap, and child order top-to-bottom matches the children array order

#### Scenario: Adding a child reflows siblings

- **WHEN** a second child is added to a node that had one child
- **THEN** both children are repositioned so neither overlaps and the parent stays vertically centred on them

#### Scenario: Measured size replaces the estimate

- **WHEN** a node's rendered width is measured wider than its text-length estimate
- **THEN** the layout is recomputed with the measured width and its right-hand neighbours no longer overlap it

### Requirement: Floating subtrees are laid out from their own position

Each floating root SHALL be placed at its stored position and its subtree laid out LR relative to it; the primary tree's layout SHALL NOT move when a floating root is moved.

#### Scenario: Move a floating root

- **WHEN** a floating root's position changes from (300, 200) to (500, 200)
- **THEN** every node in that subtree shifts by (+200, 0) and primary-tree node positions are unchanged

### Requirement: Collapsed nodes hide their subtree

A node with `collapsed: true` SHALL render a collapsed indicator with its descendant count and SHALL contribute no descendants to the layout; expanding restores them. The user SHALL toggle collapse and expand through the context-menu item 折叠子节点/展开子节点 (spec canvas-editing "Context menu") or through the node's collapse control, which carries the indicator (spec canvas-editing "Collapse control on the node").

#### Scenario: Collapse and expand

- **WHEN** the user collapses a node with four descendants
- **THEN** the four descendants are not rendered, the node shows "4", and the layout closes the gap; expanding renders them again in the same order

### Requirement: Canvas pans and zooms

The canvas SHALL support panning (Space+drag or middle-button drag) and wheel zoom clamped between 25% and 200%, and SHALL offer a "fit to content" action that frames all roots.

#### Scenario: Fit to content

- **WHEN** the user triggers fit-to-content on a map with a floating subtree far from the primary tree
- **THEN** both the primary tree and the floating subtree are fully visible in the viewport

#### Scenario: Zoom clamps

- **WHEN** the user wheel-zooms in past 200% and then out past 25%
- **THEN** the zoom stops at 200% and then at 25%

#### Scenario: Space-drag pans

- **WHEN** Space is held and the canvas is dragged 100 px to the right over a node
- **THEN** the viewport shifts by 100 px, no node is moved and the selection is unchanged

### Requirement: Layout is deterministic

The same map and the same node sizes SHALL always produce the same positions.

#### Scenario: Re-layout without changes

- **WHEN** layout runs twice on an unchanged map with identical measured sizes
- **THEN** both runs produce identical positions for every node

### Requirement: Large maps stay responsive while dragging

On a generated 500-node map, dragging a leaf node for two seconds SHALL keep the median frame time at or below 16.7 ms and the 95th percentile at or below 33 ms, measured with the Chrome DevTools Performance panel on a production build on the developer's machine (design D11). This requirement is verified by a manual profiling note in the PR's Runtime evidence, not by CI.

#### Scenario: 500-node drag profile

- **WHEN** the 500-node fixture is opened in a production build and a leaf is dragged for two seconds under the Performance recorder
- **THEN** the recorded median frame is ≤ 16.7 ms and p95 ≤ 33 ms, and the PR's Runtime evidence states both numbers and the memoisation applied if a first run missed them

### Requirement: Opening a map frames its measured content

When a map is opened, the canvas SHALL frame its measured content with padding after rendered node sizes are available. Initial zoom SHALL remain between the existing 25% minimum and 100%; a single-node map SHALL open at 100%. When all visible node boxes can fit within those zoom limits, every box SHALL be inside the padded canvas. When measured content cannot fit at 25%, the canvas SHALL center the measured content bounds at 25% and SHALL NOT zoom below the floor. This initial framing SHALL occur once per map opening and SHALL NOT persist or restore a viewport across sessions.

#### Scenario: Single-node map opens without magnification

- **WHEN** a newly created map containing only its primary root is opened
- **THEN** the complete root box is inside the padded canvas below the header and the zoom is 100%

#### Scenario: Measured map opens fully visible

- **WHEN** a map with a primary tree and a floating subtree is opened or reopened without activating fit-to-content
- **THEN** every visible node box is inside the padded canvas, initial zoom is between 25% and 100%, and no viewport from a previous session is restored

#### Scenario: Oversized measured map respects the zoom floor

- **WHEN** the deterministic 500-node map, whose measured bounds cannot fit in the canvas at 25%, is opened
- **THEN** the zoom is exactly 25%, the measured content bounds are centered, the primary root is visible, and all 500 nodes remain rendered without zooming below the floor

#### Scenario: Later edits do not restart initial framing

- **WHEN** the user pans or zooms after the initial framing and then changes map content without creating or editing an off-screen node
- **THEN** the canvas does not refit the whole map or restore the initial viewport

### Requirement: Creation and title editing keep their target visible

When keyboard creation or title editing targets a node outside the current viewport, the canvas SHALL translate by the smallest amount needed to reveal that node's complete box with padding. This movement SHALL preserve zoom and SHALL NOT move any map node or persist a viewport. A target already fully visible SHALL NOT cause viewport movement.

#### Scenario: Two keyboard-created siblings remain reachable

- **WHEN** a user creates two children with Tab/Enter without first activating fit-to-content
- **THEN** both child boxes are inside the canvas below the header and either child can be selected with the mouse

#### Scenario: Off-screen editing target is revealed

- **WHEN** the user pans away from a node and creates or starts title editing for that node
- **THEN** the target's complete box becomes visible with padding and the zoom is unchanged

#### Scenario: Visible editing target does not move the canvas

- **WHEN** title editing starts for a node whose complete box is already visible
- **THEN** the viewport remains unchanged

### Requirement: Layout changes animate and new nodes fade in

The canvas SHALL animate layout changes as follows:

- When a layout change moves a rendered node, the node SHALL transition to its new position with a 200 ms transform transition.
- A newly rendered node SHALL fade in from opacity 0 to 1 over 200 ms.
- Both SHALL settle exactly at the positions the deterministic layout computes.
- The live drag preview SHALL follow the pointer without transition.
- A structural move (for example a reparenting drop, a detach to a floating root, or the undo or redo of one) can reorder the rendered nodes. A node whose element is reinserted by that reorder MAY jump to its new position without the transition, but it SHALL NOT fade in again.
- When the user prefers reduced motion, neither the transition nor the fade SHALL be applied.

#### Scenario: Sibling shifts smoothly

- **WHEN** a child is added above an existing sibling with motion allowed
- **THEN** the sibling's computed style carries the 200 ms transform transition and its box settles exactly at the computed layout position

#### Scenario: New node fades in

- **WHEN** a node is created with motion allowed
- **THEN** the new node's content carries the 200 ms opacity fade-in and settles at opacity 1

#### Scenario: Drag preview is immediate

- **WHEN** a node is being dragged
- **THEN** the dragged nodes carry no transform transition

#### Scenario: Reduced motion

- **WHEN** the user agent prefers reduced motion
- **THEN** layout changes and new nodes appear at their final positions without transition or fade

### Requirement: Nodes have a maximum width and wrap their titles

While its title is not being edited, a node's box, with every indicator the box holds, SHALL be at most 280 px wide. The collapse control sits outside the box and is not counted (`canvas-editing` "Collapse control on the node").

- A title that fits on one line within that width SHALL stay on one line, and the box SHALL be only as wide as its content.
- A longer title SHALL wrap onto further lines inside the box.
- A word too long for one line SHALL break at any character.
- Nothing SHALL be clipped: the whole title stays visible inside the box, neither cut off nor shortened with an ellipsis.

While the inline title editor is open on a node, the node follows `canvas-editing` "Inline title editing", which this requirement leaves unchanged.

The layout SHALL use each node's measured size after wrapping, its width and its height. Before a node is first measured, the estimate SHALL account for the maximum width: the estimated width SHALL NOT exceed 280 px, and a title estimated to need several lines at that width SHALL get the estimated height of that many lines.

#### Scenario: Long title wraps

- **WHEN** a node's title is 120 characters long
- **THEN** the node's box is at most 280 px wide, the title is shown on several lines, and the whole title is visible inside the box

#### Scenario: Overlong word breaks

- **WHEN** a node's title is one unbroken word of 120 characters
- **THEN** the node's box is at most 280 px wide, the word continues on further lines, and no text extends outside the box

#### Scenario: Indicators count towards the width

- **WHEN** a node with a 120-character title carries a note
- **THEN** the node's box, note indicator included, is at most 280 px wide and the whole title is visible

#### Scenario: Short title stays on one line

- **WHEN** a node's title is `想法`
- **THEN** the title is shown on one line and the box is narrower than 280 px

#### Scenario: Layout uses the wrapped size

- **WHEN** node A's title wraps to three lines, and A has a next sibling B and a child C
- **THEN** the boxes of A and B do not overlap, C's box starts to the right of A's box, and C's left edge is at most 280 px plus the column gap from A's left edge

#### Scenario: Estimate accounts for the maximum width

- **WHEN** a node with a 120-character title is laid out before its first measurement
- **THEN** the size used for it is at most 280 px wide and taller than the size used for a node titled `想法`
