## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Collapsed nodes hide their subtree

A node with `collapsed: true` SHALL render a collapsed indicator with its descendant count and SHALL contribute no descendants to the layout; expanding restores them. The user SHALL toggle collapse and expand through the context-menu item 折叠子节点/展开子节点 (spec canvas-editing "Context menu") or through the node's collapse control, which carries the indicator (spec canvas-editing "Collapse control on the node").

#### Scenario: Collapse and expand

- **WHEN** the user collapses a node with four descendants
- **THEN** the four descendants are not rendered, the node shows "4", and the layout closes the gap; expanding renders them again in the same order
