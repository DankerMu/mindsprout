## MODIFIED Requirements

### Requirement: The node menu imports pasted text under a node

The node context menu item 导入文本… SHALL act on the right-clicked node, whether it is a tree node, the primary root or a floating root. Choosing it SHALL open a modal dialog with a multi-line text input, 导入 and 取消.

- **Title.** The dialog SHALL be titled `导入到「<target title>」`, where `<target title>` is the text of the right-clicked node. A target whose text is empty SHALL read `导入到「未命名节点」`. A title too long for the dialog SHALL be truncated in the visible title only: the dialog's accessible name SHALL always be the whole title.
- **Modal.** While the dialog is open, the editor outside it SHALL NOT be operable.
- **Focus.** The dialog SHALL open with keyboard focus in the text input.

导入文本… SHALL be disabled in any of these cases:

- more than one node is selected;
- an AI session (Generate, Grow, Import or Chat) is running;
- an earlier AI request in this editor visit answered `ai-unavailable`.

The session case is a state of the menu registry only. No user can see it, because the node menu does not open while an AI session runs (`canvas-editing` "Context menu"): a right-click on a node then opens no menu.

In the dialog, 导入 SHALL be disabled while the text is blank after trimming. Pressing 导入 SHALL close the dialog and start one import session with scope `node` on the right-clicked node. 取消 SHALL close the dialog without sending a request or changing the map. Escape SHALL close the dialog as 取消 does. The dialog SHALL have no close control other than 取消 and Escape. A press outside the dialog SHALL NOT close it and SHALL NOT change the typed text. On every close, by 导入, 取消 or Escape, keyboard focus SHALL return to the canvas.

#### Scenario: Menu item on one node

- **WHEN** the user right-clicks a node while nothing else is selected and no session runs
- **THEN** 导入文本… is enabled and choosing it opens the dialog

#### Scenario: Multi-selection disables import

- **WHEN** two nodes are selected and the user right-clicks one of them
- **THEN** 导入文本… is disabled

#### Scenario: Menu item during a session

- **WHEN** a Generate, Grow, Import or Chat session runs and the user right-clicks a node
- **THEN** no node menu opens, so 导入文本… cannot be chosen

#### Scenario: The registry disables the item during a session

- **WHEN** the menu registry computes the items for a node while a Generate, Grow, Import or Chat session runs
- **THEN** it reports 导入文本… as disabled, with no reason

#### Scenario: Blank text in the dialog

- **WHEN** the dialog's text input is empty or holds only whitespace
- **THEN** the dialog's 导入 is disabled

#### Scenario: Cancel the dialog

- **WHEN** the user types a text in the dialog and presses 取消
- **THEN** the dialog closes, no request is sent, and the map and undo history are unchanged

#### Scenario: Import into a floating tree

- **WHEN** the user imports a text through 导入文本… on a floating root
- **THEN** the new nodes appear under that floating root

#### Scenario: Menu import on an empty primary root

- **WHEN** the user imports through 导入文本… on the primary root of an empty map
- **THEN** the request has scope `node`, and the root text and the map title stay unchanged

#### Scenario: Dialog names its target

- **WHEN** the user chooses 导入文本… on a node whose text is `读书笔记`
- **THEN** a modal dialog titled `导入到「读书笔记」` opens, that title is its accessible name, and keyboard focus is in its text input

#### Scenario: Target with an empty title

- **WHEN** the user chooses 导入文本… on a node whose text is empty
- **THEN** the dialog is titled `导入到「未命名节点」`

#### Scenario: Long target title

- **WHEN** the user chooses 导入文本… on a node whose text is 200 characters long
- **THEN** the visible title is truncated and stays inside the dialog, and the dialog's accessible name is `导入到「<the whole 200 characters>」`

#### Scenario: No other close control

- **WHEN** the dialog is open
- **THEN** its only controls are the text input, 导入 and 取消

#### Scenario: Escape closes the dialog

- **WHEN** the user types a text in the dialog and presses Escape
- **THEN** the dialog closes, no request is sent, and the map and undo history are unchanged

#### Scenario: A press outside keeps the dialog

- **WHEN** the user types a text in the dialog and presses on the canvas outside it
- **THEN** the dialog stays open with the typed text, and the selection and the map are unchanged

#### Scenario: Focus returns to the canvas on every close

- **WHEN** the dialog is closed by 取消, by Escape or by 导入
- **THEN** keyboard focus is on the canvas each time
