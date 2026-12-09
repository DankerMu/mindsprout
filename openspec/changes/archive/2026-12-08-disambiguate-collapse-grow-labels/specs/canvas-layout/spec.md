# Spec Delta

## MODIFIED Requirements

### Requirement: Collapsed nodes hide their subtree

A node with `collapsed: true` SHALL render a collapsed indicator with its descendant count and SHALL contribute no descendants to the layout; expanding restores them. In M1 the indicator is display only: collapse and expand SHALL be toggled solely through the context-menu item 折叠子节点/展开子节点 (spec canvas-editing "Context menu"); clicking the indicator SHALL NOT change the map.

#### Scenario: Collapse and expand

- **WHEN** the user collapses a node with four descendants
- **THEN** the four descendants are not rendered, the node shows "4", and the layout closes the gap; expanding renders them again in the same order
