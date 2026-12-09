# Spec Delta

## MODIFIED Requirements

### Requirement: Grow is offered on any single node

The node context menu SHALL contain an `AI 生长` submenu with four items, in this order: 展开, 换个角度, 精简, 举例. 展开 SHALL show the shortcut `Ctrl/Cmd+Enter`. Each item SHALL act on the right-clicked node, whether it is a tree node, the primary root or a floating root.

On a collapsed target, the top-level collapse toggle SHALL use the accessible name 展开子节点 while the Grow child remains 展开, so both operations are uniquely locatable. Choosing 展开子节点 SHALL restore existing descendants without starting Grow. Choosing `AI 生长 → 展开` SHALL start exactly one expand session, restore the existing descendants, and append new children under the existing Grow contract.

The submenu SHALL be disabled in any of these cases:

- more than one node is selected;
- a generation or Grow session is running;
- an earlier AI request in this editor visit answered `ai-unavailable`.

精简 SHALL also be disabled when the target has fewer than two children. 换个角度, 展开 and 举例 SHALL be enabled on leaves.

#### Scenario: Submenu on a leaf

- **WHEN** the user right-clicks a node without children while nothing else is selected
- **THEN** the `AI 生长` submenu offers 展开, 换个角度 and 举例 enabled, and 精简 disabled

#### Scenario: Submenu on the primary root

- **WHEN** the user right-clicks the primary root that has three children
- **THEN** all four Grow items are enabled

#### Scenario: Floating root

- **WHEN** the user right-clicks a floating root and chooses 展开
- **THEN** the new children appear under that floating root

#### Scenario: Multi-node selection

- **WHEN** two nodes are selected and the user right-clicks one of them
- **THEN** the `AI 生长` submenu is disabled

#### Scenario: AI unavailable

- **WHEN** an earlier AI request in this editor visit answered `ai-unavailable`
- **THEN** the `AI 生长` submenu is disabled for the rest of the visit

#### Scenario: Collapsed target distinguishes Grow from expanding children

- **WHEN** a collapsed target with existing descendants exposes both its collapse toggle and the `AI 生长` submenu
- **THEN** 展开子节点 and 展开 each have exactly one accessible menuitem, choosing 展开子节点 restores the descendants with zero Grow requests, and choosing `AI 生长 → 展开` on the collapsed target starts exactly one successful expand session that restores the descendants and appends the expected new children
