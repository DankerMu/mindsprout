## MODIFIED Requirements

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
