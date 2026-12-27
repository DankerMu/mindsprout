# editor-shortcuts Specification

## Purpose

Give three everyday editor actions a key: opening and closing the chat panel, collapsing or expanding the selected node, and editing its note. Each key activates a control the editor already has, and the capability states where each key is inert and which menu items show a hint.

## Requirements

### Requirement: Ctrl/Cmd+/ opens and closes the chat panel

Ctrl/Cmd+/ SHALL open the chat panel while it is closed and close it while it is open, at every viewport width. Which key presses count as Ctrl/Cmd+/ is defined by "Ctrl/Cmd+/ matches the character whatever Shift is".

**Where it works.** The shortcut SHALL act while keyboard focus is:

- on the canvas, where the canvas keys of `canvas-editing` act;
- in the editor header;
- anywhere inside the chat panel, including its message input.

**Where it is inert.** While keyboard focus is in the note text area, at any viewport width, or anywhere in the empty-canvas form of `topic-generation` "Topic input appears only on an empty map", in either mode, the shortcut SHALL do nothing. The cases of "The shortcuts are inert during composition, under a menu or a modal dialog, and during a title edit" apply as well. Keyboard focus in any other place is not pinned by this requirement.

**What it does.** The shortcut SHALL activate a control the editor already has, at every viewport width:

- while the panel is closed, the 对话 control (`chat-panel` "The 对话 button opens a docked chat panel"), which below 640 px is the entry 对话 of the overflow menu (`responsive-viewing` "The narrow editor header collapses into an overflow menu"); the overflow menu itself SHALL NOT open;
- while the panel is open, the panel's 关闭对话 control.

The shortcut SHALL do exactly what activating that control does. Opening below 640 px therefore shows the chat drawer, closes an open note drawer and moves keyboard focus into the chat drawer. Closing, at every width, leaves the 对话 control not pressed and puts keyboard focus on the canvas.

**It counts as the control.** Wherever a requirement lists the controls that open or close the chat panel or the chat drawer, Ctrl/Cmd+/ SHALL count as the control it activates, and SHALL NOT be a further way: an opening by the shortcut is an opening by 对话, and a closing by it is a closing by 关闭对话. The lists of `chat-panel` "The 对话 button opens a docked chat panel" and of `responsive-viewing` "Chat and note are modal full-width drawers, one at a time" therefore stay complete as written.

**During an AI session.** The shortcut SHALL work while an AI session runs, as the 对话 control does. It is not a tree-editing shortcut, and the session locks leave it working (`topic-generation` "Tree editing is locked while generating", `node-grow` "Generation and Grow share one session lock", `text-import` "Import shares the AI session lock", `chat-panel` "Chat shares the AI session lock"). Closing the panel by it SHALL leave a running chat session running (`chat-panel` "Closing the panel leaves the chat session running").

**Drawers.** A chat or note drawer is not a modal dialog for this capability, so below 640 px the shortcut works while a drawer is open, from the places listed under "Where it works": with keyboard focus inside the chat drawer it closes that drawer, and with keyboard focus in the header row while the note drawer is open it opens the chat drawer in the note drawer's place, as choosing 对话 in the overflow menu does.

#### Scenario: Open from the canvas

- **WHEN** the viewport is 1280 px wide, the chat panel is closed, keyboard focus is on the canvas and the user presses Ctrl/Cmd+/
- **THEN** the panel is shown docked to the right of the canvas and the 对话 button is pressed

#### Scenario: Close from the message input

- **WHEN** the chat panel is open, keyboard focus is in its message input and the user presses Ctrl/Cmd+/
- **THEN** the panel is not shown, the 对话 button is not pressed, and the canvas has keyboard focus

#### Scenario: Toggle from the editor header

- **WHEN** keyboard focus is on the 返回导图列表 link of the editor header, the chat panel is closed, and the user presses Ctrl/Cmd+/ twice
- **THEN** the panel is shown after the first press, and after the second press it is not shown and the canvas has keyboard focus

#### Scenario: Inert in the note text area

- **WHEN** the viewport is 1280 px wide, node N is the only selected node, keyboard focus is in the note text area holding `第一行`, the chat panel is closed and the user presses Ctrl/Cmd+/
- **THEN** the chat panel is not shown, the note text area still has keyboard focus and still holds `第一行`

#### Scenario: Inert in the topic form

- **WHEN** a newly created map is open, the chat panel is closed, and the user presses Ctrl/Cmd+/ with keyboard focus in the topic input and, another time, in the 粘贴文本 text area
- **THEN** the chat panel is not shown either time, and keyboard focus stays where it was

#### Scenario: Works during a chat session

- **WHEN** a chat session runs with the panel open, keyboard focus is on the canvas and the user presses Ctrl/Cmd+/
- **THEN** the panel closes, the session keeps running, and the header Stop control stays visible until the session ends

#### Scenario: Works during a Grow session

- **WHEN** a Grow session runs, the chat panel is closed, keyboard focus is on the canvas and the user presses Ctrl/Cmd+/ and, once the panel is shown, presses it again
- **THEN** the panel is shown after the first press and not shown after the second, the session keeps running, and the tree changes only by streamed ops

#### Scenario: Chat drawer below 640 px

- **WHEN** the viewport is 390 px wide, no drawer is open, keyboard focus is on the canvas, and the user presses Ctrl/Cmd+/ and then presses it again with keyboard focus in the drawer's message input
- **THEN** the first press opens the chat drawer with keyboard focus inside it, and the second press closes it and leaves keyboard focus on the canvas

#### Scenario: Note drawer open below 640 px

- **WHEN** the viewport is 390 px wide, the note drawer is open for node N, and the user presses Ctrl/Cmd+/ with keyboard focus in the note field and then, after moving keyboard focus to the overflow menu button in the header row without opening the menu, presses it again
- **THEN** the first press changes nothing and the note drawer stays open, and the second press shows the chat drawer with keyboard focus inside it and closes the note drawer

### Requirement: Ctrl/Cmd+/ matches the character whatever Shift is

A key press SHALL count as Ctrl/Cmd+/ when the key it reports is the character `/`, Ctrl or Cmd is held, and Alt is not held. The state of Shift SHALL NOT matter, so a keyboard layout that types `/` with Shift works. Ctrl and Cmd SHALL each be accepted. A `/` key press with neither Ctrl nor Cmd held, or with Alt held, SHALL NOT toggle the chat panel.

#### Scenario: Ctrl and Cmd each match

- **WHEN** the chat panel is closed, keyboard focus is on the canvas, and the user presses `/` with Ctrl held and, after closing the panel, `/` with Cmd held
- **THEN** the panel opens each time

#### Scenario: A layout that types the character with Shift

- **WHEN** the keyboard layout types `/` with Shift+7, the chat panel is closed, keyboard focus is on the canvas, and the user presses Ctrl+Shift+7, so the key press reports `/` with Ctrl and Shift held
- **THEN** the panel opens

#### Scenario: Alt held

- **WHEN** the chat panel is closed, keyboard focus is on the canvas, and a key press reports `/` with Ctrl and Alt held
- **THEN** the panel stays closed

#### Scenario: No Ctrl or Cmd

- **WHEN** the chat panel is closed, keyboard focus is on the canvas, and the user presses `/` with no modifier
- **THEN** the panel stays closed

### Requirement: Ctrl/Cmd+. collapses or expands the selected node

While keyboard focus is on the canvas, exactly one node is selected and that node has children, Ctrl+. (Cmd+. on macOS) SHALL collapse the node when it is expanded and expand it when it is collapsed.

The shortcut SHALL make the same change as activating that node's collapse control (`canvas-editing` "Collapse control on the node"): one `update_node` that flips the node's `collapsed`, as one undo step, with the selection unchanged.

The shortcut SHALL do nothing and raise no error:

- while keyboard focus is anywhere other than on the canvas, including the chat panel's message input, the note text area and the empty-canvas form;
- while no node or more than one node is selected;
- while the selected node has no children;
- while tree editing is locked by an AI session: the shortcut is a tree-editing shortcut under `topic-generation` "Tree editing is locked while generating", `node-grow` "Generation and Grow share one session lock", `text-import` "Import shares the AI session lock" and `chat-panel` "Chat shares the AI session lock";
- in the cases of "The shortcuts are inert during composition, under a menu or a modal dialog, and during a title edit".

#### Scenario: Collapse the selected node

- **WHEN** expanded node N with four descendants is the only selected node, keyboard focus is on the canvas and the user presses Ctrl/Cmd+.
- **THEN** the four descendants are not rendered, exactly one undo step was added, N is still the only selected node, and one undo expands N again

#### Scenario: Expand the selected node

- **WHEN** collapsed node N with four hidden descendants is the only selected node, keyboard focus is on the canvas and the user presses Ctrl/Cmd+.
- **THEN** the four descendants are rendered again in the same order and exactly one undo step was added

#### Scenario: Several nodes selected

- **WHEN** two expanded nodes that each have children are selected, keyboard focus is on the canvas and the user presses Ctrl/Cmd+.
- **THEN** both nodes are still expanded and the undo history is unchanged

#### Scenario: No node selected

- **WHEN** no node is selected, keyboard focus is on the canvas and the user presses Ctrl/Cmd+.
- **THEN** the map and the undo history are unchanged and no console error is logged

#### Scenario: Selected node without children

- **WHEN** node L without children is the only selected node, keyboard focus is on the canvas and the user presses Ctrl/Cmd+.
- **THEN** no `update_node` is dispatched, L's `collapsed` and the undo history are unchanged, and no console error is logged

#### Scenario: Tree editing locked by an AI session

- **WHEN** a Grow session runs, expanded node N with children is the only selected node, keyboard focus is on the canvas and the user presses Ctrl/Cmd+.
- **THEN** N is still expanded, the undo history is unchanged by the key, and no console error is logged

#### Scenario: Focus in the message input

- **WHEN** expanded node N with children is the only selected node, the chat panel is open, keyboard focus is in its message input and the user presses Ctrl/Cmd+.
- **THEN** N is still expanded, the undo history is unchanged, and the message input still has keyboard focus

#### Scenario: Focus in the note text area

- **WHEN** the viewport is 1280 px wide, expanded node N with children is the only selected node, keyboard focus is in the note text area and the user presses Ctrl/Cmd+.
- **THEN** N is still expanded and the undo history is unchanged

### Requirement: Shift+Enter edits the selected node's note

While keyboard focus is on the canvas and exactly one node is selected, Shift+Enter SHALL activate the context-menu item 编辑备注 for that node (`canvas-editing` "Context menu" and "Context menu item scope"), at every viewport width. The menu SHALL NOT open. The shortcut SHALL do exactly what the item does for the node its menu was opened on:

- **640 px and above.** Keyboard focus SHALL move to the text area of the note panel, which shows that node's note (`canvas-editing` "Note panel").
- **Below 640 px.** The note drawer SHALL open for that node with keyboard focus in the note field, and then behaves as `responsive-viewing` "The note drawer opens only on request" and "Chat and note are modal full-width drawers, one at a time" define.

**It counts as the item.** Wherever a requirement lists what opens the note or the note drawer, Shift+Enter SHALL count as the item 编辑备注, and SHALL NOT be a further way. The list of `responsive-viewing` "The note drawer opens only on request", which names that item, therefore stays complete as written.

The key press itself SHALL NOT change the selection, the map or the undo history; it SHALL NOT create a node and SHALL NOT start a Grow session.

The shortcut SHALL do nothing and raise no error:

- while keyboard focus is anywhere other than on the canvas; in a text field the key acts on that field only;
- while no node or more than one node is selected;
- while tree editing is locked by an AI session: the shortcut is a tree-editing shortcut under the four session-lock requirements that "Ctrl/Cmd+. collapses or expands the selected node" names;
- in the cases of "The shortcuts are inert during composition, under a menu or a modal dialog, and during a title edit".

#### Scenario: Focus moves to the note text area

- **WHEN** the viewport is 1280 px wide, node N is the only selected node, keyboard focus is on the canvas and the user presses Shift+Enter
- **THEN** the note text area of N's note panel has keyboard focus, N is still the only selected node, no node was created, no Grow request was sent, and the undo history is unchanged

#### Scenario: A note typed after the shortcut

- **WHEN** the viewport is 1280 px wide, node N is the only selected node, and the user presses Shift+Enter on the canvas, types `要点` and clicks blank canvas
- **THEN** N's note is `要点`, N shows the note indicator, and exactly one undo step was added

#### Scenario: Note drawer below 640 px

- **WHEN** the viewport is 390 px wide, node N is the only selected node, no drawer is open, keyboard focus is on the canvas and the user presses Shift+Enter
- **THEN** the note drawer opens, shows N's note and has keyboard focus in the note field, and N is still the only selected node

#### Scenario: Several nodes selected

- **WHEN** two nodes are selected, keyboard focus is on the canvas and the user presses Shift+Enter, at a viewport 1280 px wide and, another time, 390 px wide
- **THEN** keyboard focus stays on the canvas, no note text area has keyboard focus, no note drawer is shown, and the map is unchanged

#### Scenario: No node selected

- **WHEN** no node is selected, keyboard focus is on the canvas and the user presses Shift+Enter
- **THEN** keyboard focus stays on the canvas, the map is unchanged and no console error is logged

#### Scenario: Inert during an AI session

- **WHEN** a Grow session runs, node N is the only selected node, keyboard focus is on the canvas and the user presses Shift+Enter, at a viewport 1280 px wide and, another time, 390 px wide
- **THEN** keyboard focus stays on the canvas, no note drawer is shown, and no console error is logged

#### Scenario: Shift+Enter in the note text area stays in the field

- **WHEN** node N is the only selected node, keyboard focus is in the note text area, and the user presses Shift+Enter, in the note panel at a viewport 1280 px wide and, another time, in the note drawer at 390 px wide
- **THEN** each time the note text area still has keyboard focus, N is still the only selected node, no node was created, and the note panel or the note drawer is still shown

### Requirement: The shortcuts are inert during composition, under a menu or a modal dialog, and during a title edit

Ctrl/Cmd+/, Ctrl/Cmd+. and Shift+Enter SHALL each do nothing of their own and raise no error in these cases. Nothing of their own means: the chat panel is neither opened nor closed, no node's `collapsed` changes, no undo step is added, and keyboard focus is not moved to a note field.

- **Text composition.** The key press is part of a text composition of an input method.
- **An open menu.** The node context menu or one of its submenus is open (`canvas-editing` "Context menu"), or a menu of the editor header is open: the session menu, another header menu, or below 640 px the overflow menu (`responsive-viewing` "The narrow editor header collapses into an overflow menu").
- **An open modal dialog.** A dialog built on the shared dialog or the shared confirmation dialog is open (`ui-foundation` "The shared confirmation dialog behaves the same everywhere"), such as the import dialog of `text-import` and the 清空对话 confirmation of `chat-panel`.
- **Inline title editing.** A title is being edited inline (`canvas-editing` "Inline title editing"). The key acts on the title editor only.

What the key does to the menu, the dialog or the title editor that holds keyboard focus stays as the capability that owns it defines.

A narrow-width drawer, chat or note, is not a modal dialog for this requirement: an open drawer alone makes no shortcut inert.

#### Scenario: Text composition on the canvas keys

- **WHEN** expanded node N with children is the only selected node, the chat panel is closed, keyboard focus is on the canvas, and key presses of Ctrl/Cmd+., Shift+Enter and Ctrl/Cmd+/ each arrive as part of a text composition
- **THEN** N is still expanded, the undo history is unchanged, no note text area has keyboard focus, and the chat panel is not shown

#### Scenario: Text composition in the message input

- **WHEN** the chat panel is open, a text composition is in progress in its message input, and a Ctrl/Cmd+/ key press arrives as part of that composition
- **THEN** the panel is still open and the message input still has keyboard focus

#### Scenario: Open context menu

- **WHEN** the chat panel is closed, the node context menu is open on expanded node N that has children, and the user presses Ctrl/Cmd+. and Ctrl/Cmd+/
- **THEN** N is still expanded, the undo history is unchanged, and the chat panel is not shown

#### Scenario: Shift+Enter under an open context menu opens no note

- **WHEN** the viewport is 1280 px wide, node N is the only selected node, the node context menu is open on another node M that has children, keyboard focus is on the item 折叠子节点 and the user presses Shift+Enter
- **THEN** the note text area does not have keyboard focus and N's note is unchanged

#### Scenario: Open overflow menu below 640 px

- **WHEN** the viewport is 390 px wide, no drawer is open, the header's overflow menu is open and the user presses Ctrl/Cmd+/
- **THEN** the chat drawer is not shown

#### Scenario: Open confirmation dialog

- **WHEN** the chat panel is open with two turns listed, the 清空对话 confirmation is open and the user presses Ctrl/Cmd+/
- **THEN** the confirmation is still open, the panel is still open, and no clear request was sent

#### Scenario: Open import dialog

- **WHEN** expanded node N with children is the only selected node, the chat panel is closed, the import dialog is open on N, and the user presses Ctrl/Cmd+., Ctrl/Cmd+/ and Shift+Enter
- **THEN** the import dialog is still open, N is still expanded, the undo history is unchanged, the chat panel is not shown, and no note text area has keyboard focus

#### Scenario: Inline title editing

- **WHEN** the title editor is open on expanded node N that has children and is the only selected node, the chat panel is closed, and the user presses Ctrl/Cmd+. and Ctrl/Cmd+/
- **THEN** the title editor is still open with its draft, N is still expanded, and the chat panel is not shown

#### Scenario: Shift+Enter during a title edit opens no note

- **WHEN** the title editor is open on node N, the only selected node, and the user presses Shift+Enter, at a viewport 1280 px wide and, another time, 390 px wide
- **THEN** no note text area has keyboard focus and no note drawer is shown

### Requirement: The node menu shows the two shortcut hints

The node context menu of `canvas-editing` "Context menu" SHALL show a shortcut hint on two of its items:

| item                                      | hint          |
| ----------------------------------------- | ------------- |
| 折叠子节点/展开子节点, under either label | `Ctrl/Cmd+.`  |
| 编辑备注                                  | `Shift+Enter` |

The hint SHALL be visible text on the item, whichever node the menu is opened on, and SHALL be set on the item in the menu registry. It SHALL NOT be part of the item's accessible name, which stays 折叠子节点, 展开子节点 or 编辑备注. It SHALL NOT change the item's place in the menu, when the item is enabled, or what the item does. Everything else about the menu stays as `canvas-editing` "Context menu" defines.

#### Scenario: Hints on an expanded node

- **WHEN** the user right-clicks expanded node N that has children
- **THEN** the item 折叠子节点 shows `Ctrl/Cmd+.` and the item 编辑备注 shows `Shift+Enter`, and the two accessible names are 折叠子节点 and 编辑备注

#### Scenario: Hint under the other label

- **WHEN** the user right-clicks collapsed node N
- **THEN** the item 展开子节点 shows `Ctrl/Cmd+.` and its accessible name is 展开子节点

#### Scenario: The menu is otherwise unchanged

- **WHEN** the user right-clicks a node
- **THEN** the menu shows its ten items in the order of `canvas-editing` "Context menu", with 折叠子节点/展开子节点 fifth and 编辑备注 seventh

### Requirement: Existing keys keep their behaviour

This capability SHALL NOT change what any existing key does:

- **The message input.** The chat panel's message input SHALL keep its own keys: apart from Ctrl/Cmd+/, every key pressed in it SHALL do what it does without this capability. Shift+Enter there SHALL NOT focus a note field or open the note drawer, whatever is selected.
- **The canvas keys of `canvas-editing`.** Tab and Enter ("Create child and sibling nodes", "Creation on roots adds a child"), F2 ("Inline title editing"), Delete and Backspace ("Delete selection"), the arrow keys, Cmd/Ctrl+A and Esc ("Selection"), Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z ("Undo and redo shortcuts and buttons"), and their inertness in text fields ("Shortcuts are inert while editing text").
- **Grow.** Ctrl/Cmd+Enter (`node-grow` "Ctrl/Cmd+Enter expands the selected node").

Enter without Shift SHALL still create a node and SHALL NOT focus a note field. Ctrl/Cmd+Enter SHALL still start 展开 and SHALL NOT focus a note field.

#### Scenario: Shift+Enter in the message input

- **WHEN** the viewport is 1280 px wide, node N is the only selected node, the chat panel is open, keyboard focus is in the message input holding `第一行`, and the user presses Shift+Enter
- **THEN** the message input still has keyboard focus, the note text area does not have keyboard focus, and N's note is unchanged

#### Scenario: Shift+Enter in the message input below 640 px

- **WHEN** the viewport is 390 px wide, node N is the only selected node, the chat drawer is open, keyboard focus is in its message input and the user presses Shift+Enter
- **THEN** the chat drawer is still open with keyboard focus in the message input, and the note drawer is not shown

#### Scenario: Enter in the message input creates no node

- **WHEN** node N, which is not a root, is the only selected node, the chat panel is open, keyboard focus is in the empty message input and the user presses Enter
- **THEN** no node is created and no note text area has keyboard focus

#### Scenario: Enter on the canvas still creates a sibling

- **WHEN** node N, which is not a root, is the only selected node, keyboard focus is on the canvas and the user presses Enter
- **THEN** a new node appears as N's next sibling with its title input focused, and no note text area has keyboard focus

#### Scenario: Ctrl/Cmd+Enter still starts 展开

- **WHEN** one node is selected, AI is available, keyboard focus is on the canvas and the user presses Ctrl/Cmd+Enter
- **THEN** a 展开 session starts on that node and no note text area has keyboard focus
