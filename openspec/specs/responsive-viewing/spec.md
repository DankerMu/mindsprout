# responsive-viewing Specification

## Purpose

State what every page guarantees on a phone-width screen: it can be read without horizontal scrolling and no control is lost. Viewing is guaranteed at that width; editing is not.

## Requirements

### Requirement: One breakpoint at 640 px separates the narrow layout

The app SHALL have one layout breakpoint, at a viewport width of 640 px. Below 640 px the narrow layout of this capability SHALL apply; at 640 px and above, the desktop layout. No other width changes the layout: a tablet in portrait, which is 640 px wide or wider, gets the desktop layout.

#### Scenario: Either side of the breakpoint

- **WHEN** a map is open at a viewport 639 px wide and then at 640 px wide
- **THEN** at 639 px the header is the narrow header with its overflow menu ("The narrow editor header collapses into an overflow menu"), and at 640 px it is the header of `editor-chrome`

#### Scenario: Tablet portrait width

- **WHEN** a map is open at a viewport 768 px wide
- **THEN** the header is the header of `editor-chrome`, and the chat panel and the note panel are docked as `chat-panel` and `canvas-editing` define for 640 px and above

### Requirement: No page scrolls horizontally at 390 px

At a viewport 390 px wide, no page SHALL scroll horizontally: the sign-in page, the registration page, the library, the editor, the settings page, the admin page, the not-found page and the status pages (`page-states`).

#### Scenario: Public and list pages

- **WHEN** the sign-in page, the registration page, the library, the settings page and the admin page are each opened at a viewport 390 px wide
- **THEN** none of them can be scrolled horizontally

#### Scenario: Editor

- **WHEN** a map is opened at a viewport 390 px wide
- **THEN** the page cannot be scrolled horizontally, and the header is not folded into vertical text

#### Scenario: Not-found and status pages

- **WHEN** an unknown route, an unknown map, an unreadable map, `/admin` as a non-administrator and a library whose list cannot be read are each shown at a viewport 390 px wide
- **THEN** none of them can be scrolled horizontally

### Requirement: The narrow editor header collapses into an overflow menu

Below 640 px the editor header SHALL show, in one row, the 返回导图列表 link, the map title on one line with an ellipsis (`editor-chrome`), the save status (`map-persistence`) and one overflow menu. The overflow menu SHALL hold every other header control: the 对话 control, 备注 ("The note drawer opens only on request"), the session menu's entries and the controls other capabilities put in the header.

While an AI session of any kind (Generate, Grow, Import or Chat) runs, the 停止生成 control SHALL also be in the header row, outside the overflow menu, because `topic-generation`, `node-grow`, `text-import` and `chat-panel` each require the Stop control to be visible for the whole session. What the control does is defined there. The header row stays visible and operable while a drawer is open ("Chat and note are modal full-width drawers, one at a time"), so the control can be used for the whole session.

#### Scenario: Narrow header

- **WHEN** a map is open at a viewport 390 px wide and no AI session runs
- **THEN** the header is one row that shows the 返回导图列表 link, the truncated title, the save status and one overflow menu, and the 对话 button and the session menu are not in the row

#### Scenario: Overflow menu contents

- **WHEN** the user opens the overflow menu at a viewport 390 px wide
- **THEN** it offers 对话, 备注, 模型设置, the theme switch (`theme`) and 退出登录, and it offers 管理后台 to the administrator

#### Scenario: Theme switch in the overflow menu

- **WHEN** the system setting is light and the user chooses 深色 in the overflow menu at a viewport 390 px wide
- **THEN** the editor is shown in the dark theme, and the overflow menu marks 深色 as the current choice

#### Scenario: Stop stays in the header row

- **WHEN** a map is open at a viewport 390 px wide and a generation runs
- **THEN** the header row shows 停止生成 without the overflow menu being opened, and activating it stops the generation

#### Scenario: Stop for every session kind

- **WHEN** a map is open at a viewport 390 px wide and a Grow session, an Import session and a Chat session each run
- **THEN** the header row shows 停止生成 during each of them and no longer shows it once the session ends

### Requirement: Nothing is removed at phone width

Every control a page offers at 640 px and above SHALL be offered below 640 px. An editor header control with no place of its own in the narrow header SHALL be in the header's overflow menu.

#### Scenario: Chat from the overflow menu

- **WHEN** the user chooses 对话 in the overflow menu at a viewport 390 px wide
- **THEN** the chat panel opens

### Requirement: Chat and note are modal full-width drawers, one at a time

Below 640 px the chat panel and the note panel SHALL each be a drawer that spans the full viewport width; neither SHALL be docked beside the canvas, and the canvas SHALL keep its width. What each panel holds and does is defined by `chat-panel` and `canvas-editing`.

**Where the drawer sits.** The canvas area is everything of the editor below the header row. A drawer SHALL lie over the canvas area only: it SHALL NOT cover the header row, and it SHALL leave part of the canvas area visible.

**What an open drawer blocks.** A drawer is modal over the canvas area, and over nothing else:

- The canvas area outside the drawer SHALL NOT be operable. A press, a key or a touch there SHALL NOT select, edit, pan or zoom and SHALL NOT open a menu; the only effect of a press there is to close the drawer ("Closing" below). Keyboard focus SHALL NOT reach the canvas area outside the drawer.
- The header row ("The narrow editor header collapses into an overflow menu") SHALL stay visible and operable: the 返回导图列表 link, the save status with its 重试 control, the overflow menu and, while an AI session runs, 停止生成.
- The editor notice (`notices`) SHALL stay visible above the drawer, and its controls SHALL stay operable.

**Focus.** When a drawer opens, keyboard focus SHALL move into it. While it is open, Tab and Shift+Tab SHALL move focus among the drawer, the header row and the notice only, with one exception: in each pass through the tab order, in either direction, focus MAY stop at most once on the invisible, `aria-hidden` focus guard that the drawer's component library places at the drawer's edge.

**Closing.** Each drawer SHALL have a close control: 关闭对话 in the chat drawer (`chat-panel`), and a control whose accessible name is 关闭备注 in the note drawer. A drawer SHALL close in each of these ways, and in no other except the one "The note drawer opens only on request" adds for a removed node:

- its close control is activated;
- Escape is pressed while keyboard focus is inside the drawer;
- the canvas area outside the drawer is pressed. The press SHALL close the drawer and do nothing else;
- the other drawer is opened ("One at a time" below), or 对话 is chosen in the overflow menu while the chat drawer is open (`chat-panel`: the 对话 control is a toggle).

A press on the header row or on the notice is not a press outside the drawer: it SHALL operate the control pressed and SHALL NOT close the drawer by itself.

After a close by the close control, by Escape or by a press outside, keyboard focus SHALL be on the canvas. Closing a drawer SHALL NOT change the selection and SHALL NOT stop a running AI session (`chat-panel` "Closing the panel leaves the chat session running").

**One at a time.** At most one of the two drawers SHALL be open. While a drawer is open, the canvas and its context menu are not operable, so the only controls that can open the other drawer are 对话 and 备注 in the overflow menu. Choosing the one for the other drawer SHALL close the open drawer and open the other, with keyboard focus in the drawer that opened. Choosing 备注 while the note drawer is open SHALL leave it open.

**The note when its drawer closes.** Closing the note drawer, in any of the ways above, counts as leaving the note field: text typed and not yet committed SHALL be committed as one update and one undo step, as `canvas-editing` "Note panel" defines. A note that was not changed SHALL commit nothing.

#### Scenario: Chat drawer

- **WHEN** the chat panel is opened at a viewport 390 px wide
- **THEN** it is a drawer 390 px wide over the canvas area, the header row and part of the canvas are still visible, and the canvas keeps its width

#### Scenario: Note drawer

- **WHEN** the note drawer is opened at a viewport 390 px wide
- **THEN** it is a drawer 390 px wide over the canvas area, the header row and part of the canvas are still visible, and the canvas keeps its width

#### Scenario: Focus moves into the drawer and stays off the canvas

- **WHEN** the chat drawer is opened at a viewport 390 px wide and the user presses Tab until focus has passed every focusable control once
- **THEN** focus is inside the drawer right after it opens, and afterwards rests only on controls of the drawer and of the header row, apart from at most one stop on the invisible focus guard, and never on the canvas or a node

#### Scenario: The header row stays operable

- **WHEN** the chat drawer is open at a viewport 390 px wide and the user opens the overflow menu
- **THEN** the overflow menu opens with its entries, and the chat drawer is still open

#### Scenario: Stop with the note drawer open

- **WHEN** a Grow session runs at a viewport 390 px wide, one node is selected, the user opens the note drawer from 备注 in the overflow menu and then activates 停止生成 in the header row
- **THEN** the header row shows 停止生成 while the drawer is open, the session stops as `node-grow` defines, and the note drawer is still open

#### Scenario: Stop with the chat drawer open

- **WHEN** an Import session runs at a viewport 390 px wide, the user opens the chat drawer from 对话 in the overflow menu and then activates 停止生成 in the header row
- **THEN** the header row shows 停止生成 while the drawer is open, the session stops as `text-import` defines, and the chat drawer is still open

#### Scenario: The notice stays operable above a drawer

- **WHEN** an editor notice is shown at a viewport 390 px wide, the user opens the chat drawer and then activates the notice's 关闭提示
- **THEN** the notice is visible while the drawer is open, it is gone after 关闭提示, and the chat drawer is still open

#### Scenario: Close control

- **WHEN** the note drawer is open at a viewport 390 px wide and the user activates 关闭备注
- **THEN** the drawer is closed and the canvas has keyboard focus

#### Scenario: Escape closes the drawer

- **WHEN** the chat drawer and, another time, the note drawer is open at a viewport 390 px wide with keyboard focus inside it, and the user presses Escape
- **THEN** the drawer is closed and the canvas has keyboard focus each time

#### Scenario: A press outside closes the drawer and does nothing else

- **WHEN** node N is the only selected node, the note drawer is open at a viewport 390 px wide, and the user presses node M on the part of the canvas the drawer leaves visible
- **THEN** the drawer is closed, N is still the only selected node, M is not selected, and the canvas has keyboard focus

#### Scenario: Opening the chat drawer closes the note drawer

- **WHEN** the note drawer is open at a viewport 390 px wide and the user chooses 对话 in the overflow menu
- **THEN** the chat drawer is shown with keyboard focus inside it, and the note drawer is closed

#### Scenario: Opening the note drawer closes the chat drawer

- **WHEN** node N is the only selected node, the chat drawer is open at a viewport 390 px wide and the user chooses 备注 in the overflow menu
- **THEN** the note drawer is shown with N's note and keyboard focus inside it, and the chat drawer is closed

#### Scenario: The open drawer's own entry

- **WHEN** at a viewport 390 px wide the user chooses 对话 in the overflow menu while the chat drawer is open and, another time, 备注 while the note drawer is open
- **THEN** the chat drawer closes, and the note drawer stays open

#### Scenario: Closing the note drawer commits the typed note

- **WHEN** the user types `第一行` into the note drawer of node N at a viewport 390 px wide and closes the drawer by 关闭备注, and does the same again closing by Escape, by a press outside and by choosing 对话 in the overflow menu
- **THEN** each time N's note is the typed text, N shows the note indicator, and exactly one undo step was added

#### Scenario: An unchanged note commits nothing

- **WHEN** the note drawer of node N is opened and closed at a viewport 390 px wide without typing
- **THEN** N's note and the undo history are unchanged

### Requirement: The note drawer opens only on request

Below 640 px, selecting a node SHALL NOT open the note drawer. The drawer SHALL open only from:

- 备注 in the header's overflow menu, which SHALL be enabled while exactly one node is selected and disabled otherwise, and opens the drawer for that node;
- the context-menu item 编辑备注, which opens the drawer for the right-clicked node (`canvas-editing` "Context menu item scope"). The context menu can be opened only while no drawer is open and no AI session runs.

The drawer SHALL open with keyboard focus in the note field. It SHALL close as "Chat and note are modal full-width drawers, one at a time" defines, and closing it SHALL NOT change the selection. The note field inside it follows `canvas-editing` "Note panel".

A running AI session can remove a node. When the node whose note the drawer shows is removed from the map, the drawer SHALL close and SHALL commit nothing.

#### Scenario: Selecting a node opens no drawer

- **WHEN** a map is open at a viewport 390 px wide and the user selects a node
- **THEN** the node is selected and no note drawer is shown

#### Scenario: 备注 needs exactly one selected node

- **WHEN** the user opens the overflow menu at a viewport 390 px wide with no node selected, with one node selected, and with two nodes selected
- **THEN** 备注 is enabled only with one node selected

#### Scenario: 备注 opens the drawer

- **WHEN** node N is the only selected node at a viewport 390 px wide and the user chooses 备注 in the overflow menu
- **THEN** the note drawer opens, shows N's note and has keyboard focus in the note field

#### Scenario: 编辑备注 opens the drawer

- **WHEN** the node context menu is open on node N at a viewport 390 px wide and the user chooses 编辑备注
- **THEN** the note drawer opens and shows N's note

#### Scenario: Closing keeps the selection

- **WHEN** the note drawer is open for the selected node N and the user closes it by 关闭备注, by Escape or by a press outside
- **THEN** the drawer is closed and N is still the only selected node

#### Scenario: The drawer's node is removed

- **WHEN** the note drawer shows node N's note at a viewport 390 px wide and a running AI session deletes N
- **THEN** the note drawer is closed, and no note update is dispatched

### Requirement: The canvas pans and zooms by touch

Below 640 px, while no drawer is open, a one-finger drag on blank canvas SHALL pan the canvas, and a pinch SHALL zoom it. Zoom stays within the limits of `canvas-layout` "Canvas pans and zooms". Rubber-band selection stays a mouse gesture (`canvas-editing` "Selection"): a touch drag SHALL NOT select nodes.

#### Scenario: Touch pan

- **WHEN** a map is open at a viewport 390 px wide and the user drags blank canvas 100 px to the right with one finger
- **THEN** the viewport shifts by 100 px, no node is moved and the selection is unchanged

#### Scenario: Pinch zoom

- **WHEN** a map is open at a viewport 390 px wide and the user pinches the canvas outward and then inward
- **THEN** the map zooms in and then out

#### Scenario: Touch drag does not rubber-band select

- **WHEN** a map is open at a viewport 390 px wide and the user drags one finger across blank canvas so that the drag passes over three nodes
- **THEN** no node becomes selected

### Requirement: Phone width guarantees viewing only

Below 640 px the app SHALL guarantee that every page can be read and that a map can be viewed. It does not guarantee editing. The README's `## Known Limitations` SHALL state that editing is not supported at phone width.

#### Scenario: Viewing a map on a phone

- **WHEN** a signed-in user opens a map at a viewport 390 px wide
- **THEN** the map's nodes are shown and the canvas can be panned and zoomed

#### Scenario: The limitation is published

- **WHEN** the README's `## Known Limitations` is read
- **THEN** it has an entry stating that editing is not supported at phone width
