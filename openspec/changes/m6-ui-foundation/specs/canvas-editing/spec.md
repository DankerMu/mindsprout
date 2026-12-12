## ADDED Requirements

### Requirement: Collapse control on the node

A node with children SHALL carry a collapse control. A node without children SHALL carry none.

- **Collapsed node.** The control SHALL always be shown, SHALL display the number of hidden descendants, and SHALL have the accessible name `展开子节点（已折叠 <count> 个节点）`. Activating it SHALL expand the node.
- **Expanded node.** The control SHALL be shown as a collapse mark only while the node is selected or the pointer is over the node or the control, and SHALL have the accessible name `折叠子节点`. Activating it SHALL collapse the node. Showing or hiding the mark SHALL NOT move any node.

Activating the control SHALL make the same change as the menu item 折叠子节点/展开子节点 on that node: one `update_node` that flips that node's `collapsed`, as one undo step. It SHALL NOT change the selection.

Where the control sits and how it is operated:

- It SHALL be a control of its own, outside the node's title button: the title button SHALL contain no other interactive control.
- It SHALL sit outside the node's box, so it takes none of the 280 px of `canvas-layout` "Nodes have a maximum width and wrap their titles".
- It SHALL be operated by pointer only and SHALL NOT be a Tab stop. From the keyboard, collapse and expand stay available through the menu item.

While an AI session locks tree editing, or while a title is being edited, activating the control SHALL do nothing and raise no error.

#### Scenario: Collapse from the control

- **WHEN** expanded node N with four descendants is selected and the user activates its collapse control
- **THEN** the four descendants are not rendered, the control shows "4", exactly one undo step was added, and one undo expands N again

#### Scenario: Expand from the control

- **WHEN** node N is collapsed with four hidden descendants and the user activates its collapse control
- **THEN** the four descendants are rendered again in the same order and exactly one undo step was added

#### Scenario: Collapse mark only on a selected or hovered node

- **WHEN** expanded node N with children is neither selected nor under the pointer, and the pointer then moves over N
- **THEN** N shows no collapse control at first, shows the collapse mark while the pointer is over it, and no node changes position

#### Scenario: Leaf has no control

- **WHEN** a node has no children
- **THEN** it shows no collapse control, selected or not

#### Scenario: The selection is unchanged

- **WHEN** node M is the only selected node and the user activates the collapse control of collapsed node N
- **THEN** N expands and M is still the only selected node

#### Scenario: Control is inert during an AI session

- **WHEN** an AI session runs and the user activates the collapse control of a node
- **THEN** the node's collapsed state and the undo history are unchanged and no console error is logged

#### Scenario: Control is inert during a title edit

- **WHEN** the title editor is open on a node and the user activates the collapse control of collapsed node N
- **THEN** N stays collapsed and no console error is logged

#### Scenario: Control is outside the title button and the box

- **WHEN** a node with children is rendered
- **THEN** its collapse control is not a descendant of the node's title button, the title button contains no other button, and the control lies outside the node's box

#### Scenario: Control is not a Tab stop

- **WHEN** no node is selected and the user presses Tab from the canvas until focus leaves the editor
- **THEN** focus never rests on a collapse control

### Requirement: Roots are emphasised

The primary root and every floating root SHALL render heavier than non-root nodes, in the light and the dark theme and with or without a colour token. The emphasis SHALL follow the node's current place in the forest: a node gains it when it becomes a floating root and loses it when it is moved under another node. The emphasis SHALL NOT change the node's accessible name or its colour token.

#### Scenario: Both kinds of root stand out

- **WHEN** a map with a primary root, one floating root and several descendants is shown
- **THEN** the two roots render with the root emphasis and no other node does

#### Scenario: Emphasis follows a detach

- **WHEN** the user detaches child C into a floating root, then undoes once
- **THEN** C renders with the root emphasis while it is a floating root and without it after the undo

### Requirement: Edges are not keyboard focus stops

An edge between two nodes SHALL NOT be focusable. Tab and Shift+Tab SHALL never move focus to an edge.

#### Scenario: Tab skips edges

- **WHEN** no node is selected and the user presses Tab from the canvas until focus leaves the editor
- **THEN** focus never rests on an edge

## MODIFIED Requirements

### Requirement: Selection

Click SHALL select a single node; Shift+click SHALL toggle a node in the selection; a mouse drag on empty canvas SHALL rubber-band select; Cmd/Ctrl+A SHALL select all visible nodes; Esc SHALL clear the selection; arrow keys SHALL move a single selection to parent (←, a no-op on any root), first child (→, a no-op on a collapsed node — its children are not rendered and the selection SHALL stay visible), previous (↑) or next (↓) sibling. A touch drag SHALL NOT rubber-band select; below 640 px it pans the canvas (`responsive-viewing` "The canvas pans and zooms by touch").

#### Scenario: Rubber-band selection

- **WHEN** the user drags a rectangle over three nodes on empty canvas with the mouse
- **THEN** exactly those three nodes are selected

#### Scenario: Arrow navigation

- **WHEN** node N with two children is selected and the user presses →
- **THEN** N's first child is the only selected node

#### Scenario: Arrow left on a floating root

- **WHEN** floating root F is selected and the user presses ←
- **THEN** F stays the only selected node

#### Scenario: Arrow right on a collapsed node

- **WHEN** collapsed node N with two hidden children is selected and the user presses →
- **THEN** N stays the only selected node and no hidden node is selected

### Requirement: Context menu

Right-click on a node SHALL open a menu with these ten items:

- 添加子节点
- 添加兄弟节点
- 重命名
- 删除
- 折叠子节点/展开子节点
- 设置颜色, with six tokens plus 无颜色
- 编辑备注
- 脱离为浮动节点
- AI 生长, a submenu whose items and enablement are defined by `node-grow`
- 导入文本…, enabled under the same conditions as the `AI 生长` submenu, whose dialog and session are defined by `text-import`

Some items are disabled on roots:

- 添加兄弟节点 and 脱离为浮动节点 SHALL be disabled on every root, primary or floating.
- 删除 SHALL be disabled on the primary root only.

The menu SHALL be built from a registry so later features can add items.

The six colour choices SHALL display 红 / 橙 / 黄 / 绿 / 蓝 / 紫 as their accessible names. Each SHALL include an `aria-hidden` swatch that matches the corresponding node colour in light and dark themes. The English tokens remain internal values.

**Submenus.** 设置颜色 and `AI 生长` each open a submenu.

- A submenu SHALL open as a popup of its own. Opening it SHALL NOT move or resize the items of the parent menu, which stays open.
- Each of the two parent items SHALL be marked with an arrow. The arrow SHALL NOT be part of the item's accessible name.
- **In a viewport at least 640 px wide and 480 px high**, a submenu SHALL open beside its parent item, and the menu and its submenus SHALL lie fully inside the viewport.
- **In a smaller viewport**, the menu and an open submenu SHALL each stay inside the viewport, and every item of each SHALL be reachable: a popup taller than the viewport scrolls within itself. A submenu MAY cover part of its parent menu instead of opening beside its parent item.

**Keyboard and focus.**

- When the menu opens, keyboard focus SHALL move into it.
- ArrowDown and ArrowUp SHALL move focus between the items of the menu or submenu that has focus.
- Enter and Space SHALL activate the focused item: an enabled action runs once and the menu closes; a submenu's parent item opens its submenu.
- ArrowRight on a submenu's parent item SHALL open the submenu. ArrowLeft in a submenu SHALL close that submenu.
- Escape pressed while a submenu is open SHALL close only that submenu and return focus to its parent item. Escape pressed while no submenu is open SHALL close the menu and return focus to the canvas.
- A press outside the menu SHALL close it and SHALL run no item.
- After an item that has no focus target of its own has run, such as 折叠子节点, 删除 or a colour choice, keyboard focus SHALL be on the canvas. An item that opens the title editor, the note field or the import dialog leaves focus there.
- While the menu or a submenu is open, no key SHALL run a canvas shortcut.

Keyboard and pointer behaviour not listed here is the menu component's own and is not pinned by this requirement.

**Disabled items.** In the open menu, a disabled item SHALL show the reason it is disabled as secondary text on the item, visible whenever the item is. The reason SHALL also be the item's accessible description and SHALL NOT be part of its accessible name. An enabled item SHALL show no reason. The reasons are:

| item                           | disabled when                                                                           | reason               |
| ------------------------------ | --------------------------------------------------------------------------------------- | -------------------- |
| 添加兄弟节点                   | the target is a root, primary or floating                                               | `根节点没有兄弟节点` |
| 删除                           | the target is the primary root                                                          | `主根不能删除`       |
| 脱离为浮动节点                 | the target is the primary root                                                          | `主根不能脱离`       |
| 脱离为浮动节点                 | the target is a floating root                                                           | `已经是浮动节点`     |
| `AI 生长`, 导入文本…           | AI is unavailable: an earlier AI request in this editor visit answered `ai-unavailable` | `AI 未配置`          |
| `AI 生长`, 导入文本…           | AI is available and more than one node is selected                                      | `选中了多个节点`     |
| 精简, in the `AI 生长` submenu | the target has fewer than two children                                                  | `至少需要两个子节点` |

`node-grow` and `text-import` also disable `AI 生长` and 导入文本… while an AI session runs. That case has no reason, because the menu does not open during a session: menus do nothing then (`topic-generation` "Tree editing is locked while generating", and the session-lock requirements of `node-grow`, `text-import` and `chat-panel`).

#### Scenario: Menu on the primary root

- **WHEN** the user right-clicks the primary root
- **THEN** the menu shows all ten items, with 添加兄弟节点, 删除 and 脱离为浮动节点 disabled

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

#### Scenario: Import item is last

- **WHEN** the user right-clicks a node
- **THEN** 导入文本… is the tenth and last item, after the `AI 生长` submenu

#### Scenario: Submenu opens beside its parent item

- **WHEN** in a viewport 1280 px wide and 720 px high the user right-clicks a tree node and opens the `AI 生长` submenu
- **THEN** 展开, 换个角度, 精简 and 举例 appear in a popup of their own beside the `AI 生长` item, and the ten items of the parent menu keep their size and place

#### Scenario: Submenu parents carry an arrow

- **WHEN** the menu is open
- **THEN** 设置颜色 and `AI 生长` each show an arrow, no other item does, and their accessible names are 设置颜色 and AI 生长

#### Scenario: Menu and submenu stay inside the viewport

- **WHEN** in a viewport 640 px wide and 480 px high the user opens the menu on a node near the bottom-right corner of the viewport and then opens its `AI 生长` submenu
- **THEN** the menu with all ten items and the submenu both lie fully inside the viewport, and the submenu is beside the `AI 生长` item

#### Scenario: Menu in a phone-sized viewport

- **WHEN** in a viewport 390 px wide and 844 px high the user opens the menu on a node near the right edge of the viewport and then opens the 设置颜色 submenu
- **THEN** the menu and the submenu each lie inside the viewport, each of the ten items and of the seven colour choices can be reached, and choosing 蓝 gives the node the `blue` token

#### Scenario: Focus enters the menu

- **WHEN** the user right-clicks a node
- **THEN** keyboard focus is inside the menu

#### Scenario: Arrow keys move focus and Enter activates

- **WHEN** the menu is open on a node that is not a root, focus is on 添加兄弟节点, and the user presses ArrowDown, ArrowUp, ArrowDown and then Enter
- **THEN** focus moves to 重命名, 添加兄弟节点 and 重命名 in turn, the title editor opens on that node with keyboard focus in it, and the menu is closed

#### Scenario: Space activates and focus returns to the canvas

- **WHEN** the menu is open on expanded node N that has children, focus is on 折叠子节点, and the user presses Space
- **THEN** N is collapsed, exactly one undo step was added, the menu is closed, and the canvas has keyboard focus

#### Scenario: ArrowRight opens and ArrowLeft closes a submenu

- **WHEN** focus is on 设置颜色 and the user presses ArrowRight, then ArrowLeft
- **THEN** the colour submenu opens and then closes, the parent menu is still open, and the map and undo history are unchanged

#### Scenario: Enter and Space open a submenu

- **WHEN** focus is on 设置颜色 and the user presses Enter, and in another opening of the menu presses Space
- **THEN** the colour submenu opens each time

#### Scenario: Pick a colour with the keyboard

- **WHEN** focus is on 设置颜色 in node N's menu and the user presses ArrowRight, moves focus to 蓝 with the arrow keys and presses Enter
- **THEN** N renders with the `blue` token, exactly one undo step was added, the menu and its submenu are closed, and the canvas has keyboard focus

#### Scenario: Escape closes only an open submenu

- **WHEN** the colour submenu is open and the user presses Escape
- **THEN** the submenu closes, focus is on 设置颜色, the parent menu is still open, and the map, selection and undo history are unchanged

#### Scenario: Escape closes the menu

- **WHEN** the menu is open with no submenu open and the user presses Escape
- **THEN** the menu closes, the canvas has keyboard focus, and the map, selection and undo history are unchanged

#### Scenario: Canvas shortcuts are inert while the menu is open

- **WHEN** the menu is open on a node while another node is selected, and the user presses Cmd/Ctrl+Z, Delete, Backspace and Ctrl/Cmd+Enter
- **THEN** the other selected node is not deleted, nothing is undone, and no Grow request is sent

#### Scenario: Press outside closes the menu

- **WHEN** the menu is open and the user presses on a place outside it
- **THEN** the menu closes and no menu item has run

#### Scenario: Reasons on the primary root

- **WHEN** the user right-clicks the primary root
- **THEN** 添加兄弟节点 shows `根节点没有兄弟节点`, 删除 shows `主根不能删除` and 脱离为浮动节点 shows `主根不能脱离`, each as visible text on the item and as the item's accessible description, and the three accessible names are 添加兄弟节点, 删除 and 脱离为浮动节点

#### Scenario: Reasons on a floating root

- **WHEN** the user right-clicks floating root F
- **THEN** 添加兄弟节点 shows `根节点没有兄弟节点`, 脱离为浮动节点 shows `已经是浮动节点`, and 删除 shows no reason

#### Scenario: Reason for a multi-selection

- **WHEN** AI is available, two nodes are selected and the user right-clicks one of them
- **THEN** `AI 生长` and 导入文本… are disabled and each shows `选中了多个节点`

#### Scenario: Reason when AI is unavailable

- **WHEN** an earlier AI request in this editor visit answered `ai-unavailable`, two nodes are selected and the user right-clicks one of them
- **THEN** `AI 生长` and 导入文本… each show `AI 未配置`, not `选中了多个节点`

#### Scenario: Reason on 精简

- **WHEN** the user right-clicks a node without children while nothing else is selected and opens the `AI 生长` submenu
- **THEN** 精简 is disabled and shows `至少需要两个子节点`, and 展开, 换个角度 and 举例 show no reason

#### Scenario: Enabled items show no reason

- **WHEN** the user right-clicks a tree node that has two children while nothing else is selected, no AI session runs and AI is available
- **THEN** no item of the menu or of its two submenus shows a reason

### Requirement: Note panel

In a viewport 640 px wide or wider, selecting a single node SHALL show a side panel with a plain multi-line text area for its note. The panel SHALL be docked and non-modal: the canvas and the rest of the editor stay operable while it is shown. In a viewport narrower than 640 px, selecting a node SHALL show neither the side panel nor a drawer; the note's text area is in the note drawer, which opens as `responsive-viewing` "The note drawer opens only on request" defines.

At every width, leaving the field SHALL commit one update (an emptied note dispatches `note: null`); a node with a non-empty note SHALL show an indicator on the canvas. Markdown SHALL NOT be rendered. Closing the note drawer counts as leaving the field (`responsive-viewing` "Chat and note are modal full-width drawers, one at a time").

#### Scenario: Add a note

- **WHEN** the user types two lines into the note panel of node N and clicks elsewhere
- **THEN** N's note contains both lines, N shows the note indicator, and one undo step was added

#### Scenario: Panel does not block the canvas

- **WHEN** the viewport is 1280 px wide, node N is selected with its note panel shown, and the user clicks node M on the canvas
- **THEN** M is the only selected node and the panel shows M's note

#### Scenario: No panel on selection on a narrow screen

- **WHEN** the viewport is 390 px wide and the user selects node N
- **THEN** neither a side panel nor a note drawer is shown

### Requirement: Context menu pointer focus

Pointer presses on disabled items or non-button padding in an open node context menu SHALL preserve usable keyboard focus inside the menu. Arrow navigation and Escape dismissal SHALL remain available without refocusing or reloading. Such presses SHALL NOT change the map, selection or undo history. Enabled menu actions SHALL still activate exactly once and close the menu; title inputs outside the menu SHALL retain their native focus and context-menu behavior.

#### Scenario: Press the disabled primary-root Delete item

- **WHEN** the primary-root menu is open and the user presses the center of disabled 删除 with the mouse
- **THEN** focus remains usable inside the menu, ArrowDown moves focus to another item in the menu, and Escape closes the menu and restores canvas focus without changing the map or history

#### Scenario: Press menu padding

- **WHEN** the primary-root menu is open and the user presses its non-button padding with the mouse
- **THEN** focus remains usable inside the menu, ArrowDown navigates and Escape closes it without changing selection, map or history

#### Scenario: Activate an enabled menu action

- **WHEN** the user clicks an enabled mutating menu action
- **THEN** exactly one intended map change occurs, the menu closes, and one undo restores the prior map

#### Scenario: Right-click an inline title input

- **WHEN** the user right-clicks a focused inline title input containing a draft
- **THEN** the native contextmenu event is not cancelled, the input retains focus and draft, and no custom node menu opens
