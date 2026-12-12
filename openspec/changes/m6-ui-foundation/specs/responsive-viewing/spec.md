## Purpose

State what every page guarantees on a phone-width screen: it can be read without horizontal scrolling and no control is lost. Viewing is guaranteed at that width; editing is not.

## ADDED Requirements

### Requirement: One breakpoint at 640 px separates the narrow layout

The app SHALL have one layout breakpoint, at a viewport width of 640 px. Below 640 px the narrow layout of this capability SHALL apply; at 640 px and above, the desktop layout.

#### Scenario: Either side of the breakpoint

- **WHEN** a map is open at a viewport 639 px wide and then at 640 px wide
- **THEN** at 639 px the header is the narrow header with its overflow menu ("The narrow editor header collapses into an overflow menu"), and at 640 px it is the header of `editor-chrome`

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

While an AI session of any kind (Generate, Grow, Import or Chat) runs, the 停止生成 control SHALL also be in the header row, outside the overflow menu, because `topic-generation`, `node-grow`, `text-import` and `chat-panel` each require the Stop control to be visible for the whole session. What the control does is defined there.

#### Scenario: Narrow header

- **WHEN** a map is open at a viewport 390 px wide and no AI session runs
- **THEN** the header is one row that shows the 返回导图列表 link, the truncated title, the save status and one overflow menu, and the 对话 button and the session menu are not in the row

#### Scenario: Overflow menu contents

- **WHEN** the user opens the overflow menu at a viewport 390 px wide
- **THEN** it offers 对话, 备注, 模型设置, the theme switch (`theme`) and 退出登录, and it offers 管理后台 to the administrator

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

Below 640 px the chat panel and the note panel SHALL each be a modal drawer over the canvas that spans the full viewport width; neither SHALL be docked beside the canvas, and the canvas SHALL keep its width. At most one of the two drawers SHALL be open: opening one SHALL close the other. What each panel holds and does is defined by `chat-panel` and `canvas-editing`.

#### Scenario: Chat drawer

- **WHEN** the chat panel is opened at a viewport 390 px wide
- **THEN** it is a modal drawer 390 px wide over the canvas, and the canvas keeps its width

#### Scenario: Note drawer

- **WHEN** the note drawer is opened at a viewport 390 px wide
- **THEN** it is a modal drawer 390 px wide over the canvas, and the canvas keeps its width

#### Scenario: Opening the chat drawer closes the note drawer

- **WHEN** the note drawer is open at a viewport 390 px wide and the chat panel is opened
- **THEN** the chat drawer is shown and the note drawer is closed

#### Scenario: Opening the note drawer closes the chat drawer

- **WHEN** the chat drawer is open at a viewport 390 px wide and the note drawer is opened
- **THEN** the note drawer is shown and the chat drawer is closed

### Requirement: The note drawer opens only on request

Below 640 px, selecting a node SHALL NOT open the note drawer. The drawer SHALL open only from:

- 备注 in the header's overflow menu, which SHALL be enabled while exactly one node is selected and disabled otherwise, and opens the drawer for that node;
- the context-menu item 编辑备注, which opens the drawer for the right-clicked node (`canvas-editing` "Context menu item scope").

The drawer SHALL close by its close control. Closing it SHALL NOT change the selection. The note field inside it follows `canvas-editing` "Note panel".

#### Scenario: Selecting a node opens no drawer

- **WHEN** a map is open at a viewport 390 px wide and the user selects a node
- **THEN** the node is selected and no note drawer is shown

#### Scenario: 备注 needs exactly one selected node

- **WHEN** the user opens the overflow menu at a viewport 390 px wide with no node selected, with one node selected, and with two nodes selected
- **THEN** 备注 is enabled only with one node selected

#### Scenario: 备注 opens the drawer

- **WHEN** node N is the only selected node at a viewport 390 px wide and the user chooses 备注 in the overflow menu
- **THEN** the note drawer opens and shows N's note

#### Scenario: 编辑备注 opens the drawer

- **WHEN** the node context menu is open on node N at a viewport 390 px wide and the user chooses 编辑备注
- **THEN** the note drawer opens and shows N's note

#### Scenario: Closing keeps the selection

- **WHEN** the note drawer is open for the selected node N and the user activates its close control
- **THEN** the drawer is closed and N is still the only selected node

### Requirement: The canvas pans and zooms by touch

Below 640 px a one-finger drag on blank canvas SHALL pan the canvas, and a pinch SHALL zoom it. Zoom stays within the limits of `canvas-layout` "Canvas pans and zooms". Rubber-band selection stays a mouse gesture (`canvas-editing` "Selection"): a touch drag SHALL NOT select nodes.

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
