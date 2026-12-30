## MODIFIED Requirements

### Requirement: The empty-canvas form imports pasted text

The empty-canvas form's 粘贴文本 mode SHALL show a multi-line text input, 选择文件 and an 导入 action. When and where the form is shown, and its 主题 mode, are defined by `topic-generation`.

- **Enablement.** 导入 SHALL be enabled only when the active source is nonblank text after trimming or one selected file, no AI session (Generate, Grow, Import or Chat) is running, and no earlier AI request in this editor visit answered `ai-unavailable`. The text input SHALL have no character limit. The material endpoint enforces byte limits.
- **Scope.** Submitting SHALL prepare an import with scope `map` targeting the primary root. Only confirming the plan starts the import session.
- **While a session runs.** The text input SHALL be read-only and neither 选择文件 nor 导入 SHALL be offered.

#### Scenario: Blank text in the form

- **WHEN** no file is selected and the 粘贴文本 input is empty or holds only whitespace
- **THEN** 导入 is disabled and no request is sent

#### Scenario: Import from the form

- **WHEN** the user pastes a text into the 粘贴文本 mode of a new map and presses 导入
- **THEN** one preparation request is sent for the primary root in scope `map`, with no model call before confirmation

#### Scenario: Double import submit

- **WHEN** the user presses 导入 and presses it again before the plan is ready
- **THEN** exactly one preparation request is sent

### Requirement: The node menu imports pasted text under a node

The node context menu item 导入文本… SHALL act on the right-clicked node, whether it is a tree node, the primary root or a floating root. Choosing it SHALL open a modal dialog with a multi-line text input, 选择文件, 导入 and 取消.

- **Title.** The dialog SHALL be titled `导入到「<target title>」`, where `<target title>` is the text of the right-clicked node. A target whose text is empty SHALL read `导入到「未命名节点」`. A title too long for the dialog SHALL be truncated in the visible title only: the dialog's accessible name SHALL always be the whole title.
- **Modal.** While the dialog is open, the editor outside it SHALL NOT be operable.
- **Focus.** The dialog SHALL open with keyboard focus in the text input.

导入文本… SHALL be disabled in any of these cases:

- more than one node is selected;
- an AI session (Generate, Grow, Import or Chat) is running;
- an earlier AI request in this editor visit answered `ai-unavailable`.

The session case is a state of the menu registry only. No user can see it, because the node menu does not open while an AI session runs (`canvas-editing` "Context menu"): a right-click on a node then opens no menu.

In the dialog, 导入 SHALL be disabled while the text is blank after trimming and no file is selected. Pressing 导入 SHALL request a plan with scope `node` on the right-clicked node. The dialog SHALL retain focus during preparation. Confirming the plan SHALL close the dialog and start one import session. 取消 SHALL close the dialog, abort pending preparation and change nothing in the map. Escape SHALL close the dialog as 取消 does. The dialog SHALL have no close control other than 取消 and Escape. A press outside the dialog SHALL NOT close it and SHALL NOT change the typed text. On every close, by confirmation, 取消 or Escape, keyboard focus SHALL return to the canvas.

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

- **WHEN** no file is selected and the dialog's text input is empty or holds only whitespace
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
- **THEN** its source controls include 选择文件, and no additional dismissal control is offered

#### Scenario: Escape closes the dialog

- **WHEN** the user types a text in the dialog and presses Escape
- **THEN** the dialog closes, no request is sent, and the map and undo history are unchanged

#### Scenario: A press outside keeps the dialog

- **WHEN** the user types a text in the dialog and presses on the canvas outside it
- **THEN** the dialog stays open with the typed text, and the selection and the map are unchanged

#### Scenario: Focus returns to the canvas on every close

- **WHEN** the dialog is closed by 取消, by Escape or by confirming the plan
- **THEN** keyboard focus is on the canvas each time

### Requirement: The import request carries the text and the outline

For ordinary editor imports both phases of `POST /api/ai/material` SHALL carry the selected file or the pasted text as typed, the scope, target id, map title and forest outline of node ids, texts and child order. They SHALL NOT carry notes, colours, collapsed flags, layout, positions or chat history. For regeneration use the detached target in `tree-regeneration`. The single-phase JSON contract of `ai-import-api` remains available to direct callers.

#### Scenario: Notes stay out of the import request

- **WHEN** the target and another node carry notes and colours and the user imports a text under the target
- **THEN** the request body contains the pasted text and no note text or colour

### Requirement: Nothing changes before the first import op

Starting an ordinary import SHALL change neither the tree nor the title. For a whole, single-pass paste into the map or a node, the editor SHALL dispatch every op through the map reducer as it arrives. For files and segmented material, stage operations with the same reducer on an isolated copy. Their first applied op, including any expansion or default-title change below, SHALL occur only at successful atomic commit after terminal completion. Preview follows `tree-regeneration`. An import that ends before its first op SHALL leave the map, the title, the collapsed state and the undo history unchanged. This covers an error, Stop, and a stream that completes without ops.

#### Scenario: Import failure before the first op

- **WHEN** the server ends an import stream with `invalid-output` before any op
- **THEN** the map, title and undo history are unchanged

#### Scenario: Stop before the first op

- **WHEN** the user presses Stop before the first import op arrives
- **THEN** the map, title and undo history are unchanged and editing is unlocked

### Requirement: A map-scope import names the map

This naming rule SHALL apply only to ordinary map creation from the empty form. In that flow, an op that changes the primary root's text SHALL be applied like every other op. When it is applied to the live map and the map title is still `新导图`, the title SHALL become the new root text, as map metadata and not as part of the undo step. A custom title SHALL be kept. When no op changes the root text, the root text and the title SHALL stay unchanged and the imported nodes SHALL still be added. A map-scope Import for `tree-regeneration` SHALL leave the map title untouched through candidate generation and replacement, even when the title is `新导图`.

#### Scenario: Title from the import

- **WHEN** an import from the empty form on a map titled `新导图` sets the root text to `读书笔记`
- **THEN** the root text and the title both read `读书笔记`

#### Scenario: Custom title kept on import

- **WHEN** the map was renamed to `我的计划` before a map-scope import sets the root text to `读书笔记`
- **THEN** the title stays `我的计划` and the root text reads `读书笔记`

#### Scenario: Model never sets a title

- **WHEN** a map-scope import adds children but sends no op that changes the root text
- **THEN** the root text and the title are unchanged and the new children are present

### Requirement: A node-scope import appends under the target

A node-scope import SHALL add nodes under the target only, appending the target's new children after its existing children. It SHALL NOT change the target's text or any existing node. When the first op is applied to the live map and the target is collapsed, the target SHALL first be expanded inside the same undo step.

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

Everything an import session changes in the tree SHALL form one undo step, recorded in the editor history under the label `import`. This includes the root text in map scope and the target's expansion in node scope. One undo SHALL restore the exact pre-import tree, and redo SHALL reapply the import. This SHALL hold for completed imports and for single-pass pastes stopped or interrupted after their first live op. Discarded staging SHALL leave both history stacks intact.

#### Scenario: Undo a completed map import

- **WHEN** a map-scope import completes and the user presses Cmd/Ctrl+Z once
- **THEN** the map has only the primary root with its pre-import text

#### Scenario: Undo a node import

- **WHEN** a node-scope import completes and the user undoes once
- **THEN** the target has exactly its previous children with their ids, order and subtrees

#### Scenario: Undo a stopped import

- **WHEN** a single-pass paste was stopped after two applied ops and the user undoes once
- **THEN** the map returns to its pre-import state, and redo reapplies the two ops

### Requirement: Stop, interruption and leaving keep partial import results

For ordinary imports, Stop SHALL abort the request and keep every op already applied, closing the import as one undo step without a notice. A stream error, or a stream that ends without a terminal event, after ops were applied SHALL keep them and show the `导入中断：` notice. Leaving the editor while an import runs, by unmount or pagehide, SHALL abort the request, close the import like Stop, and save through the normal save path. Any uncommitted staged result SHALL be discarded on Stop, interruption or leaving, even after receipt of ops. After any of these, editing SHALL be unlocked.

#### Scenario: Stop mid-import

- **WHEN** the user presses Stop after the first import op was applied
- **THEN** the stream ends, the applied nodes remain, editing is unlocked and no notice is shown

#### Scenario: Error with partial results

- **WHEN** the user imports a whole, single-pass paste whose first line is `mock:error-after-1` and the server ends the stream with `provider-error` after one op
- **THEN** that op's nodes remain and the notice reads `导入中断：AI 服务出错，请稍后重试`

#### Scenario: Leaving during import

- **WHEN** the user navigates to the library after the first import op was applied and while the import runs
- **THEN** the request is aborted, and the map reopened later contains the nodes applied before leaving

#### Scenario: A failed final stage

- **WHEN** a file or segmented import has yielded a title change and children but then fails, is stopped or loses its terminal event
- **THEN** the editor retains the original tree, title, collapsed flags and history, discards late results and saves no staged changes

### Requirement: Imported content is saved by autosave

Autosave SHALL NOT save the map while an import runs. When the import ends, live changes SHALL use the existing autosave path. Discarded work SHALL NOT create a save. The source text or file, derived images and intermediate notes SHALL NOT be saved with the map.

#### Scenario: Saved after import

- **WHEN** an import completes and the user reloads after the save settles
- **THEN** the reloaded map contains the imported nodes, and the saved map document does not contain the pasted text

## ADDED Requirements

### Requirement: One source and explicit consent per editor import

The empty form and node dialog SHALL offer the same source choice. Select one file of a supported format under `document-intake`, or paste text. A picked file SHALL become the active source, with a visible filename and a remove action. Removing the file SHALL return to text input. No request SHALL merge a file with a paste. Cancelling the native picker SHALL leave the previous source untouched. Selecting a source alone SHALL NOT send it.

During preparation and consent the editor SHALL reserve the active target and block mutation and competing AI submissions. The user SHALL be able to cancel with 取消 or non-composing Escape. Keep the preparation and consent controls within one modal focus boundary, using the node dialog when already open. Consult `material-import` for disclosure, plan identity, errors and the run protocol. Confirming once SHALL admit at most one run and transfer to the ordinary AI lock and visible Stop. Cancel, invalidation or failure SHALL release the reservation and ignore any late answer. Return focus to the canvas on node dialog close and to the originating empty form control after cancellation when it still exists.

#### Scenario: A file replaces the active paste

- **WHEN** the user has pasted text and selects one supported file
- **THEN** the filename is shown and only the file will be sent for planning, with no upload until 导入

#### Scenario: Cancel preparation

- **WHEN** the user cancels a pending plan and a response arrives later
- **THEN** no model request, tree change or confirmation follows and editing is available again

#### Scenario: An unavailable provider blocks every source

- **WHEN** the visit is marked AI unavailable before a user can confirm
- **THEN** the editor discards any plan, blocks both file and pasted input submission and displays the existing AI 未配置 state without disabling manual editing

#### Scenario: Double confirmation

- **WHEN** a user confirms twice while an import is starting
- **THEN** exactly one run starts for that plan and the user can stop it from the header

### Requirement: Material errors identify the recovery action

Preserve the existing Import notices for shared failures and the special session-expiry handling. For material-specific errors the editor SHALL explain the cause in Chinese, give a recovery action and never expose raw diagnostics. On `material-plan-stale`, ask to prepare and confirm again. On `vision-unavailable`, require the user to select an image-capable model. On `material-incomplete`, report incomplete evidence and offer a manual retry. On HTTP 413 `material-too-large` with `limit: "control"`, explain that the map outline and confirmation exceed the limit and suggest reducing the outline or importing into a new empty map. For other `material-too-large` errors ask for a smaller source. On `conversion-busy`, ask to retry later. For `invalid-material`, `unsupported-material` or `conversion-failed`, ask the user to check the source or supply a supported, readable document. On transport admission errors (403 or 415), reject the request visibly and suggest reopening the editor. No error SHALL automatically resubmit or change the selected model.

#### Scenario: A large outline leaves no room for confirmation

- **WHEN** planning a one-byte paste under a node returns 413 with `limit: "control"` because the outline and echoed plan would exceed the control bound
- **THEN** the editor suggests importing into a new empty map, offers no confirmation and neither alters the current map nor starts a run

#### Scenario: Consent has expired

- **WHEN** a confirmed run returns `material-plan-stale`
- **THEN** the user sees that a new plan and confirmation are required, no resubmission occurs and no history step is added

#### Scenario: A scan cannot be understood

- **WHEN** the model rejects the scan with `vision-unavailable`
- **THEN** the user is directed to select an image-capable model, the current model stays selected and no text-only retry is made

### Requirement: Staged results must fit the map write bound

Before publishing a staged import or confirmed replacement, the editor SHALL measure the actual projected UTF-8 map write body, including its envelope, all retained content and any title and timestamp changes. A body over 1 MiB SHALL leave the live document and history unchanged and tell the user the result is too large to save. Never drop branches to make it fit.

#### Scenario: Saved document boundary

- **WHEN** a complete batch or replacement would produce a 1,048,576-byte map write, then in a separate attempt a 1,048,577-byte write
- **THEN** only the former passes this check and the latter adds no save or undo step
