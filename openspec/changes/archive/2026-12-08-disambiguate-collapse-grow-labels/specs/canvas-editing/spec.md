# Spec Delta

## MODIFIED Requirements

### Requirement: Context menu

Right-click on a node SHALL open a menu with these nine items:

- 添加子节点
- 添加兄弟节点
- 重命名
- 删除
- 折叠子节点/展开子节点
- 设置颜色, with six tokens plus 无颜色
- 编辑备注
- 脱离为浮动节点
- AI 生长, a submenu whose items and enablement are defined by `node-grow`

Some items are disabled on roots:

- 添加兄弟节点 and 脱离为浮动节点 SHALL be disabled on every root, primary or floating.
- 删除 SHALL be disabled on the primary root only.

The menu SHALL be built from a registry so later features can add items.

The six colour choices SHALL display 红 / 橙 / 黄 / 绿 / 蓝 / 紫 as their accessible names. Each SHALL include an `aria-hidden` swatch that matches the corresponding node colour in light and dark themes. The English tokens remain internal values.

#### Scenario: Menu on the primary root

- **WHEN** the user right-clicks the primary root
- **THEN** the menu shows all nine items, with 添加兄弟节点, 删除 and 脱离为浮动节点 disabled

#### Scenario: Menu on a floating root

- **WHEN** the user right-clicks floating root F
- **THEN** 添加兄弟节点 and 脱离为浮动节点 are disabled, 删除 is enabled, and choosing 删除 removes F with its subtree

#### Scenario: Set color from the menu

- **WHEN** the user picks 蓝 under 设置颜色 for node N
- **THEN** N renders with the `blue` token and one undo step was added

#### Scenario: Localized swatches match node colors

- **WHEN** the color submenu is opened in light or dark mode
- **THEN** every colour choice has its Chinese accessible name and an `aria-hidden` swatch whose computed background matches the corresponding node token in that theme

#### Scenario: Clear a color from the menu

- **WHEN** node N carries `blue` and the user picks 无颜色 under 设置颜色
- **THEN** N renders without a color token, one undo step was added, and undo restores `blue`

### Requirement: Context menu item scope

重命名, 折叠子节点/展开子节点 and 编辑备注 SHALL act on the right-clicked node only, regardless of the selection; 删除 and 设置颜色 SHALL act on the whole selection when the target is selected.

#### Scenario: Collapse with three nodes selected

- **WHEN** three nodes with children are selected and the user right-clicks one of them and chooses 折叠子节点
- **THEN** only the right-clicked node is collapsed, the other two remain expanded, and one undo step was added
