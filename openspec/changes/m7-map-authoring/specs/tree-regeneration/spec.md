## ADDED Requirements

### Requirement: Regeneration has its own source and lifetime

Choosing 重新生成 in 视图与操作 SHALL open a modal for the primary tree, independent of selection and of the initial empty-canvas form. The focused editable topic SHALL start with the current primary root text. Validate the trimmed topic at 1–200 UTF-16 code units without silently shortening it. A topic uses Generate with the detached root id. Alternatively choose a paste or one file using the same selection, plan, consent and run as `text-import` and `material-import`, always with map scope and one detached childless root. The model SHALL receive neither the old branches nor the floating trees. Selection of a source alone SHALL NOT make a model call.

Only the latest consented paste or file SHALL be available for explicit reuse in the same editor visit. Reuse SHALL require a new plan and consent. Keep this source in editor memory only. Clear it, drafts and candidates on map or account change, sign-out, session expiry, unmount or pagehide. Reloading or returning to the editor SHALL require resupplying material. Neither source nor plan nor prepared media SHALL be part of history, versions, stored maps, chat, telemetry or logs.

#### Scenario: Editable topic

- **WHEN** a child is selected and the primary root has 201 code units
- **THEN** the dialog offers the full root text, requires editing it before topic submission and accepts exactly 200 nonblank trimmed code units

#### Scenario: Material reuse

- **WHEN** the user imports a file under a floating root and chooses to reuse it for regeneration
- **THEN** the editor prepares a fresh map-scope plan for the file, runs only with fresh consent and never sends the old floating tree as the target

#### Scenario: No cross-visit material

- **WHEN** the user leaves and reopens the map, or signs into a different account
- **THEN** no prior paste or file is offered or submitted and the topic is read from the newly opened map

### Requirement: Regeneration stages a complete disposable candidate

Before work begins, capture the editor visit, account, map, source, primary root id and local content revision. The editor SHALL admit one attempt at a time. On submission of a valid topic or confirmation of a material plan, close the input dialog and apply the same exclusive AI session lock, header Stop and cancellation as Generate or Import. Stage validated ops with the map reducer in a detached tree, retaining the primary root id. Use the trimmed topic as its root text or, for material, the current root text until the model sets a title. The editor SHALL NOT dispatch candidate operations to live history, autosave them or show them in an export. An existing save of the live map may settle normally.

Only a successful terminal result with at least one child, no truncation and all required source parts SHALL open the preview. Show the complete proposed hierarchy in a read-only, scrollable modal including the proposed root text and every descendant. Explicitly warn that replacing will discard manual changes within the replaced branches. Offer 取消 and 替换 with initial focus on 取消. Both source and preview dialogs SHALL trap keyboard focus, shield editor shortcuts and ignore outside presses. 取消 or Escape outside IME composition discards the dialog's work without changing the map. Return focus to the invoking header trigger, or 更多 below 640 px, on dismissal. On successful replacement focus the canvas.

Stop, failure, missing terminal event, invalid output, truncation or loss of the owning visit SHALL discard the attempt, release its lock and ignore late events. Preserve the normal error, unavailable, session-expiry and truncation feedback, treating failed previews as having applied zero live ops. Never offer 撤销并重试 for a preview. Report an empty result as invalid output. A stopped or discarded attempt SHALL leave the live map and both history stacks unchanged.

At narrow widths a drawer already open blocks entry as defined by `editor-chrome`. A user MAY open a chat or note drawer during generation. The header Stop SHALL remain available until generation ends. A successful result while a drawer is open SHALL release the AI lock and wait in memory without taking focus or closing the drawer. Switching drawers SHALL NOT present the preview. Once both are closed, finish the normal drawer focus and note-commit transition first, then recheck freshness before showing the preview. Another AI submission or a newer attempt SHALL invalidate the waiting result. If narrowing the viewport creates a drawer while a source or preview dialog is already open, discard the dialog and its pending preparation without applying anything, keeping focus inside the drawer.

#### Scenario: Candidate completes behind a drawer

- **WHEN** at 390 px the user opens 对话 during candidate generation, the result completes, the user switches to 备注 and closes it with Escape without editing
- **THEN** neither drawer loses focus to the result, Stop disappears at completion and the still-current preview opens with focus on 取消 only after both drawers close
- **AND** if a note edit commits before presentation, the stale preview is discarded

#### Scenario: Stop while a drawer is open

- **WHEN** the user activates header Stop during candidate generation with the chat drawer open and, separately, with the note drawer open
- **THEN** the drawer stays open, the candidate is discarded and closing the drawer later shows no preview

#### Scenario: Discard an otherwise valid candidate

- **WHEN** a topic finishes successfully with a replacement subtree and the user presses Escape in the preview
- **THEN** the original content remains visible, no save of the candidate occurred, an existing redo remains available and no request starts

#### Scenario: Failure after partial output

- **WHEN** a file, paste or topic produces candidate children and then fails, stops, loses its terminal event or reports truncation
- **THEN** no replacement is offered, the original tree and history remain intact and a late success cannot reopen the preview

#### Scenario: Exclusive session

- **WHEN** the user tries to start another AI request or undo during candidate generation
- **THEN** no second request or history mutation occurs and header Stop remains usable at both widths

### Requirement: Replacing the primary tree is atomic and reversible

Only explicit 替换 on a complete candidate SHALL authorize a single commit. Recheck the attempt identity, visit, account, map, primary root and local content revision at completion and immediately before commit. Invalidate on stale input, a different target, restore, session change or any intervening content edit. Refuse a stale result with a prompt to regenerate. A late callback from a departed visit SHALL have no effect on its successor.

In one map history group, update the primary root text and expand it, then replace its children with the candidate descendants via `update_node` and `replace_children`. Preserve the primary id, notes and colour, all floating trees and positions, the map title even if it is 新导图, layout and chat. Reject any id collision with retained nodes. Before publication enforce the projected save-size check defined in `text-import`. A rejected op SHALL roll back the entire group without disturbing redo or scheduling a save of the rejected result. On success select the primary root, close the preview and use ordinary autosave with its failure and retry handling. One undo SHALL restore the exact old tree including manual edits, ids and collapsed state. Redo SHALL reapply the same candidate without a provider call.

#### Scenario: Preservation and history

- **WHEN** a collapsed primary root with notes, colour and edited descendants, a floating tree, a non-default layout and chat are present and the user confirms twice
- **THEN** exactly one group replaces the main branches and expands the primary, leaving the protected fields intact
- **AND** undo restores the original tree, redo reapplies identical ids and reopening after a successful save shows the replacement

#### Scenario: A material replacement keeps the default map title

- **WHEN** a map titled `新导图` with root `原主题` is regenerated from a file or paste whose `set_title` proposes `读书笔记`
- **THEN** the preview leaves the live root and map title unchanged, and 替换 changes the root to `读书笔记` while the title remains `新导图`
- **AND** undo restores `原主题` with the same map title, and after redo, successful save and reload the root reads `读书笔记` and the map is still titled `新导图`

#### Scenario: Reject stale confirmation

- **WHEN** an edit, version restore or map switch intervenes between generation and confirmation
- **THEN** confirmation cannot overwrite the newer content or add an undo entry

#### Scenario: Collision during commit

- **WHEN** the candidate contains an id already used by a floating root
- **THEN** the original root text and collapsed state survive, history is unchanged and no replacement is saved
