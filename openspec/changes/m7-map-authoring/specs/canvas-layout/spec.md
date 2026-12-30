## MODIFIED Requirements

### Requirement: Primary tree is laid out left-to-right automatically

The primary root's top-left SHALL be at (0, 0). Each tree SHALL have non-overlapping visible node boxes, with child boxes beyond their parent's facing edge. The effective map layout ("Map layout is optional metadata" in `map-persistence`) SHALL govern every edge:

- `LR`: children to the right, siblings top to bottom in array order. This is the default.
- `TB`: children below, siblings left to right in array order. Titles stay upright.
- `BOTH`: each root's first, third and subsequent odd-numbered children on its right, even-numbered children on its left. Within each side, siblings run top to bottom in array order. Each branch continues outwards on its assigned side at every depth. Recompute sides from the full child list when the list changes. Collapsing a branch does not renumber siblings.

The canvas SHALL connect the midpoints of facing box sides (right to left, bottom to top or left to right respectively for rightward, downward or leftward edges). A layout pass SHALL preserve the stored forest and selection. Node sizes SHALL be measured from the rendered node and fed back to the layout; before the first measurement an estimate from the text length SHALL be used.

#### Scenario: Three-level tree renders without overlap

- **WHEN** an `LR` map with a root, two children and three grandchildren is opened
- **THEN** every node box is to the right of its parent, siblings do not overlap, and child order top-to-bottom matches the children array order

#### Scenario: Adding a child reflows siblings

- **WHEN** a second child is added to a node that had one child in `LR`
- **THEN** both children are repositioned so neither overlaps and the parent stays vertically centred on them

#### Scenario: Measured size replaces the estimate

- **WHEN** in `LR` a node's rendered width is measured wider than its text-length estimate
- **THEN** the layout is recomputed with the measured width and its right-hand neighbours no longer overlap it

#### Scenario: A top-down tree uses both measured dimensions

- **WHEN** a `TB` root has children A and B of unequal widths and A wraps onto three lines above child C
- **THEN** A and B are below the root, A is left of B, C is below the bottom of A, and all three edges attach bottom to top

#### Scenario: Alternation is local to the root

- **WHEN** a `BOTH` tree has children A, B, C, D and B has a child E
- **THEN** A precedes C on the right, B precedes D on the left, E lies left of B, and the root-to-B and B-to-E edges run left side to right side
- **AND** collapsing B hides E without moving D to the other side

#### Scenario: A structural edit reassigns sides

- **WHEN** A is deleted from root children A, B, C in `BOTH`
- **THEN** B goes right and C goes left, and undo restores A and C on the right and B on the left

### Requirement: Floating subtrees are laid out from their own position

Each floating root SHALL be placed with its top-left at its stored position and its subtree laid out in the map direction relative to it. Alternation SHALL restart at each floating root. Distinct trees MAY overlap. The layout SHALL NOT move anchors to avoid that overlap. The primary tree's layout SHALL NOT move when a floating root is moved.

#### Scenario: Move a floating root

- **WHEN** a floating root's position changes from (300, 200) to (500, 200)
- **THEN** every node in that subtree shifts by (+200, 0) and primary-tree node positions are unchanged

#### Scenario: Floating tree keeps its anchor when switching

- **WHEN** a floating tree at (300, 200) with children X and Y switches from `TB` to `BOTH`
- **THEN** its anchor stays (300, 200), X goes right, Y goes left and the primary root stays at (0, 0)

### Requirement: Large maps stay responsive while dragging

In each of `LR`, `TB` and `BOTH` on a generated 500-node map, dragging a leaf node for two seconds SHALL keep the median frame time at or below 16.7 ms and the 95th percentile at or below 33 ms, measured with the Chrome DevTools Performance panel on a production build on the developer's machine (M1 canvas design D11). This requirement is verified by a manual profiling note in the PR's Runtime evidence, not by CI.

#### Scenario: 500-node drag profile

- **WHEN** the 500-node fixture is opened separately in all three layouts in a production build and a leaf is dragged for two seconds under the Performance recorder
- **THEN** in each layout the recorded median frame is ≤ 16.7 ms and p95 ≤ 33 ms, and the PR's Runtime evidence states both numbers per layout and the memoisation applied if a first run missed them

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

- **WHEN** in `LR` node A's title wraps to three lines, and A has a next sibling B and a child C
- **THEN** the boxes of A and B do not overlap, C's box starts to the right of A's box, and C's left edge is at most 280 px plus the column gap from A's left edge

#### Scenario: Estimate accounts for the maximum width

- **WHEN** a node with a 120-character title is laid out before its first measurement
- **THEN** the size used for it is at most 280 px wide and taller than the size used for a node titled `想法`

## ADDED Requirements

### Requirement: A direction switch frames measured content once

After a user changes layout the canvas SHALL fit the settled, measured bounds of all visible trees once, using the padding and 25%–100% limits of "Opening a map frames its measured content". A later switch supersedes any pending fit. Panning or zooming after the switch SHALL cancel a pending fit. Direction changes SHALL preserve collapsed states and use the existing motion preferences. Re-selecting the effective layout SHALL NOT adjust the viewport.

#### Scenario: Refit on direction change

- **WHEN** a zoomed-in canvas changes to `TB` and the visible trees can fit at 60%
- **THEN** all their visible boxes fit inside the padded viewport and a subsequent content edit alone does not restart fitting

#### Scenario: Oversized bounds and user control

- **WHEN** a switch to `BOTH` needs less than 25% to show all boxes
- **THEN** the settled bounds are centred at 25%
- **AND** after a subsequent switch, panning before measurement completes prevents a late fit from overriding that pan
