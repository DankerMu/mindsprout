# text-import Specification

## Purpose

Let a user paste a text and have AI distil it into a map, either on an empty map from the empty-canvas form or under any single node from its context menu, as one undoable AI session that shares the editor's session lock and autosave path.

## Requirements

### Requirement: The empty-canvas form imports pasted text

The empty-canvas form's 粘贴文本 mode SHALL show a multi-line text input and an 导入 action. When and where the form is shown, and its 主题 mode, are defined by `topic-generation`.

- **Enablement.** 导入 SHALL be enabled only when the text is not blank after trimming, no AI session (Generate, Grow, Import or Chat) is running, and no earlier AI request in this editor visit answered `ai-unavailable`. There SHALL be no length limit in the editor.
- **Scope.** Submitting SHALL start one import session with scope `map` whose target is the primary root.
- **While a session runs.** The text input SHALL be read-only and 导入 SHALL NOT be offered.

#### Scenario: Blank text in the form

- **WHEN** the 粘贴文本 input is empty or holds only whitespace
- **THEN** 导入 is disabled and no request is sent

#### Scenario: Import from the form

- **WHEN** the user pastes a text into the 粘贴文本 mode of a new map and presses 导入
- **THEN** exactly one import request with scope `map` and the primary root as target is sent

#### Scenario: Double import submit

- **WHEN** the user presses 导入 and presses it again before the first op arrives
- **THEN** exactly one request is sent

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

### Requirement: The import request carries the text and the outline

An import request SHALL carry the pasted text as typed, the scope, the target id, the map title, and every node's id and text in the forest. It SHALL NOT carry notes, colours, collapsed flags or positions.

#### Scenario: Notes stay out of the import request

- **WHEN** the target and another node carry notes and colours and the user imports a text under the target
- **THEN** the request body contains the pasted text and no note text or colour

### Requirement: Nothing changes before the first import op

Starting an import SHALL change neither the tree nor the title. Every op SHALL be dispatched through the map reducer as it arrives. An import that ends before its first op SHALL leave the map, the title, the collapsed state and the undo history unchanged. This covers an error, Stop, and a stream that completes without ops.

#### Scenario: Import failure before the first op

- **WHEN** the server ends an import stream with `invalid-output` before any op
- **THEN** the map, title and undo history are unchanged

#### Scenario: Stop before the first op

- **WHEN** the user presses Stop before the first import op arrives
- **THEN** the map, title and undo history are unchanged and editing is unlocked

### Requirement: A map-scope import names the map

In a map-scope import, an op that changes the primary root's text SHALL be applied like every other op. When it arrives and the map title is still `新导图`, the title SHALL become the new root text, as map metadata and not as part of the undo step. A custom title SHALL be kept. When no op changes the root text, the root text and the title SHALL stay unchanged and the imported nodes SHALL still be added.

#### Scenario: Title from the import

- **WHEN** a map-scope import on a map titled `新导图` sets the root text to `读书笔记`
- **THEN** the root text and the title both read `读书笔记`

#### Scenario: Custom title kept on import

- **WHEN** the map was renamed to `我的计划` before a map-scope import sets the root text to `读书笔记`
- **THEN** the title stays `我的计划` and the root text reads `读书笔记`

#### Scenario: Model never sets a title

- **WHEN** a map-scope import adds children but sends no op that changes the root text
- **THEN** the root text and the title are unchanged and the new children are present

### Requirement: A node-scope import appends under the target

A node-scope import SHALL add nodes under the target only, appending the target's new children after its existing children. It SHALL NOT change the target's text or any existing node. When the first op arrives and the target is collapsed, the target SHALL first be expanded inside the same undo step.

#### Scenario: Append after existing children

- **WHEN** the user imports a text under a node with two children
- **THEN** the two existing children keep their ids, order and subtrees, and the new children follow them

#### Scenario: Import on a collapsed target

- **WHEN** the user imports a text under a collapsed node with children
- **THEN** the node is expanded and shows its old and new children, and one undo restores both the children and the collapsed state

#### Scenario: Collapsed target untouched on early failure

- **WHEN** an import on a collapsed node fails before its first op
- **THEN** the node stays collapsed and no undo entry exists

### Requirement: An import is one undo step

Everything an import session changes in the tree SHALL form one undo step, recorded in the editor history under the label `import`. This includes the root text in map scope and the target's expansion in node scope. One undo SHALL restore the exact pre-import tree, and redo SHALL reapply the import. This SHALL hold for completed imports and for imports stopped or interrupted after their first op.

#### Scenario: Undo a completed map import

- **WHEN** a map-scope import completes and the user presses Cmd/Ctrl+Z once
- **THEN** the map has only the primary root with its pre-import text

#### Scenario: Undo a node import

- **WHEN** a node-scope import completes and the user undoes once
- **THEN** the target has exactly its previous children with their ids, order and subtrees

#### Scenario: Undo a stopped import

- **WHEN** an import was stopped after two ops and the user undoes once
- **THEN** the map returns to its pre-import state, and redo reapplies the two ops

### Requirement: Import shares the AI session lock

At most one AI session, Generate, Grow, Import or Chat, SHALL run at a time. While an import runs, the editor SHALL refuse every tree change other than the import's own ops: creating, deleting, moving, recolouring, editing text or notes, undo and redo. Menus, drag, toolbar controls and the shortcuts that edit the tree SHALL do nothing and raise no error. Ctrl/Cmd+/ is not a tree-editing shortcut: it opens and closes the chat panel during a session (`editor-shortcuts` "Ctrl/Cmd+/ opens and closes the chat panel"). Panning, zooming and selection SHALL remain available. The Stop control SHALL be visible for the whole import.

#### Scenario: Edit refused during import

- **WHEN** the user presses Tab, Delete or Cmd/Ctrl+Z while an import runs
- **THEN** the tree changes only by streamed ops and no console error is logged

#### Scenario: Grow refused during import

- **WHEN** an import runs and the user attempts Grow on any node
- **THEN** no Grow request is sent

#### Scenario: Import refused during Grow

- **WHEN** a Grow session runs and the user attempts an import from the form or the menu
- **THEN** no import request is sent and the map, title, history and session state are unchanged except for the active Grow stream

### Requirement: Stop, interruption and leaving keep partial import results

Stop SHALL abort the request and keep every op already applied, closing the import as one undo step without a notice. A stream error, or a stream that ends without a terminal event, after ops were applied SHALL keep them and show the `导入中断：` notice. Leaving the editor while an import runs, by unmount or pagehide, SHALL abort the request, close the import like Stop, and save through the normal save path. After any of these, editing SHALL be unlocked.

#### Scenario: Stop mid-import

- **WHEN** the user presses Stop after the first import op was applied
- **THEN** the stream ends, the applied nodes remain, editing is unlocked and no notice is shown

#### Scenario: Error with partial results

- **WHEN** the user imports a text whose first line is `mock:error-after-1` and the server ends the stream with `provider-error` after one op
- **THEN** that op's nodes remain and the notice reads `导入中断：AI 服务出错，请稍后重试`

#### Scenario: Leaving during import

- **WHEN** the user navigates to the library after the first import op was applied and while the import runs
- **THEN** the request is aborted, and the map reopened later contains the nodes applied before leaving

### Requirement: A rejected import op reverts the whole import

If the map reducer rejects a streamed import op, the editor SHALL do all of the following:

- restore the tree to its pre-import state with no undo entry;
- restore the title if the import changed it;
- abort the request and unlock editing;
- show `导入失败：AI 返回的内容无法使用，请重试`.

#### Scenario: Import reducer rejection

- **WHEN** a streamed import op targets a node that does not exist in the map
- **THEN** the map and title return to their pre-import state, undo has nothing new to undo, and the failure notice is shown

### Requirement: Import failure notices use fixed texts

Import failures SHALL show a notice built from this table:

| code                | text                              |
| ------------------- | --------------------------------- |
| `timeout`           | `生成超时，请重试`                |
| `provider-error`    | `AI 服务出错，请稍后重试`         |
| `invalid-output`    | `AI 返回的内容无法使用，请重试`   |
| `refused`           | `AI 拒绝了这段文本，请换一段文本` |
| `context-too-large` | `文本太长，超出模型的上下文长度`  |
| `network`           | `网络连接失败，请检查网络后重试`  |
| `too-large`         | `文本太大，无法发送给 AI`         |

The prefix SHALL be `导入失败：` when no op was applied, and `导入中断：` when ops were applied. When the failing provider is the user's own configuration (stream error `source: "user"`), the notice SHALL end with the suffix `（使用的是你在设置页配置的模型，请检查设置）`.

The following server answers have their own handling. In each of them the map and title SHALL be unchanged and no undo entry SHALL be added:

- `ai-unavailable`: the notice SHALL read `导入失败：AI 未配置`. For the rest of the editor visit, 导入文本… and the `AI 生长` submenu SHALL be disabled, and the empty-canvas form SHALL show `AI 未配置`.
- `provider-settings-unavailable`: the notice SHALL read `导入失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置`.
- `unauthenticated`: the editor SHALL show the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` without navigating.

#### Scenario: Import with AI unavailable

- **WHEN** the user imports a text and the server answers 503 `ai-unavailable`
- **THEN** the notice reads `导入失败：AI 未配置`, the map is unchanged, and 导入文本… is disabled afterwards

#### Scenario: Text does not fit the context

- **WHEN** an import stream ends with an `error` event `context-too-large` before any op
- **THEN** the notice reads `导入失败：文本太长，超出模型的上下文长度`, the map and title are unchanged, and no undo entry exists

#### Scenario: Import refusal

- **WHEN** the user imports a text whose first line is `mock:refused`
- **THEN** the notice reads `导入失败：AI 拒绝了这段文本，请换一段文本` and the map is unchanged

#### Scenario: Import body too large

- **WHEN** the user imports a text and the server answers 413 `too-large`
- **THEN** the notice reads `导入失败：文本太大，无法发送给 AI` and the map is unchanged

#### Scenario: Import user provider error

- **WHEN** an import stream ends with an `error` event `provider-error` and `source: "user"` before any op
- **THEN** the notice reads `导入失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）`

#### Scenario: Form available after failure

- **WHEN** a map-scope import from the form fails before any op with `provider-settings-unavailable`
- **THEN** the notice reads `导入失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置` and the form can be submitted again

### Requirement: Imported content is saved by autosave

Autosave SHALL NOT save the map while an import runs. When the import ends, the map SHALL be saved through the existing autosave path. The pasted text SHALL NOT be saved with the map.

#### Scenario: Saved after import

- **WHEN** an import completes and the user reloads after the save settles
- **THEN** the reloaded map contains the imported nodes, and the saved map document does not contain the pasted text
