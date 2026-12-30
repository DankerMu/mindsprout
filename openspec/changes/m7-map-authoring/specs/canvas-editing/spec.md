## ADDED Requirements

### Requirement: A group drop follows the active layout

For a multi-node drag the editor SHALL order normalised top-most members by laid-out top-left coordinates at drag start. Sort ascending by y then x for `LR` and `BOTH`, by x then y for `TB`, breaking exact ties by forest pre-order. Use this order for appended children and newly detached roots. Hit testing SHALL use the current node boxes. Retain pointer offsets, refusal rules, single-step undo and logical parent, child and sibling navigation in all directions. A drag whose map or layout is superseded SHALL cancel without applying its stale drop.

#### Scenario: Top-down group order

- **WHEN** A at (200, 80) and B at (40, 200) are dropped onto P
- **THEN** the appended sequence is B, A in `TB` and A, B in `LR` or `BOTH`, and undo restores both original indices

#### Scenario: Detach on the left

- **WHEN** a branch on the left of a `BOTH` root is detached onto empty canvas
- **THEN** its floating root keeps the drop position, its own child order starts on the right and undo restores the branch on the left

#### Scenario: A late release is harmless

- **WHEN** the canvas is replaced while a drag is in progress and a pointer release arrives for the former canvas
- **THEN** no move or undo step is applied to either map
