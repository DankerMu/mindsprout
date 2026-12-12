## ADDED Requirements

### Requirement: Editor header shows the save status

The ready editor's header SHALL always show exactly one save status for the open map: 已保存, 保存中… or 保存失败.

- **保存中…** SHALL show whenever the map in the editor differs from the last stored map and no save failure is current. That covers an edit waiting for the save delay ("Autosave after every change"), a write in flight, an open undo group, and an AI session whose result is not stored yet.
- **保存失败** SHALL show from a failed write until the next write starts ("Save failures are visible").
- **已保存** SHALL show otherwise: the map in the editor is the last stored map.

The last save event decides between them: a write that starts shows 保存中…, a write that fails shows 保存失败, and a write that succeeds shows 已保存 only when it stored the editor's current map. A write that succeeds while a newer change is not yet stored SHALL NOT set the status to 已保存.

#### Scenario: Opened map is saved

- **WHEN** a map is opened in the editor and no op is applied
- **THEN** the header shows 已保存 and no 重试 control

#### Scenario: Edit shows saving, then saved

- **WHEN** under a controlled clock the user renames a node and the resulting write is held before it completes
- **THEN** the header shows 保存中… from the rename, through the 500 ms save delay and while the write is held
- **AND** it shows 已保存 once the write completes successfully

#### Scenario: An older write does not report a newer edit as saved

- **WHEN** a write is in flight, the user makes another edit, and the first write then succeeds
- **THEN** the header keeps showing 保存中… until the write carrying the newer edit succeeds, and then shows 已保存

#### Scenario: A node being named shows saving

- **WHEN** the header shows 已保存 and the user creates a node with Tab and is still naming it
- **THEN** the header shows 保存中… although no write carries the unnamed node
- **AND** when the node is discarded unnamed, the header shows 已保存 again without a write

#### Scenario: An AI session shows saving

- **WHEN** a generation has applied its first op and is still running
- **THEN** the header shows 保存中…, and it shows 已保存 only after the session has ended and its result has been stored

#### Scenario: A failure stays until the next write starts

- **WHEN** the header shows 保存失败 and the user makes another edit
- **THEN** the header keeps showing 保存失败 during the save delay, and shows 保存中… when the next write starts

### Requirement: Leaving with unsaved changes asks for confirmation

While the save status is 保存中… or 保存失败, an attempt to unload the editor's document (reloading, closing the tab or window, or sending the tab to another document) SHALL trigger the browser's own leave confirmation. While the status is 已保存, unloading SHALL NOT trigger it. The confirmation's wording is the browser's.

A pending save SHALL still be flushed on `pagehide` and when the editor unmounts ("Autosave after every change"). Navigation that keeps the document, such as the 返回导图列表 link, unloads nothing and asks nothing: it SHALL keep relying on the unmount flush alone (map-library "Ready editor links back to the library"), also while the status is 保存失败.

#### Scenario: Reload during the save delay

- **WHEN** the user renames a node and reloads the page before the save delay has elapsed
- **THEN** the browser's leave confirmation appears
- **AND** choosing to stay keeps the editor open with the rename, which is then saved; choosing to leave flushes the pending save on `pagehide` as a best-effort attempt

#### Scenario: Leaving after a failed save

- **WHEN** the save status is 保存失败 and the user reloads the page or closes the tab
- **THEN** the browser's leave confirmation appears

#### Scenario: Saved map unloads without a confirmation

- **WHEN** the save status is 已保存 and the user reloads the page
- **THEN** the page reloads without a leave confirmation

#### Scenario: Return link keeps the unmount flush

- **WHEN** the user edits a node and immediately follows 返回导图列表
- **THEN** the library opens without a leave confirmation and the edit is saved by the unmount flush

#### Scenario: Return link after a failed save

- **WHEN** the save status is 保存失败 and the user follows 返回导图列表
- **THEN** the library opens without a leave confirmation, and the unmount flush is the only further attempt to save the pending map

## MODIFIED Requirements

### Requirement: Save failures are visible

A save that fails for any reason SHALL set the header save status to 保存失败 ("Editor header shows the save status") and SHALL never be swallowed. Examples are a network failure, a server error, a refused payload or an ended session. With 保存失败 the header SHALL show a 重试 control; activating it SHALL write the pending map now, without waiting for the save delay or another edit. The edit SHALL stay in the editor and remain pending until 重试, the next edit or a flush retries it. Network failures SHALL NOT switch the editor to a different store.

A failed save SHALL NOT raise an editor notice of its own. A save refused because the session has ended SHALL show 保存失败 with 重试 and, beside it, the notice and re-login link of account-auth "Session expiry while editing keeps pending edits", which keeps its text, its link and its clearing rule.

When the current stable map later saves successfully and no newer edit is pending, the status SHALL become 已保存 and the 重试 control SHALL disappear. Successful saves SHALL NOT clear notices unrelated to saving, and an older successful write SHALL NOT clear a newer edit's 保存失败 status.

#### Scenario: Write failure is visible

- **WHEN** a save request fails (the network is down or the server answers 500) after an edit
- **THEN** the header shows 保存失败 with a 重试 control, no notice appears, the edit remains in the editor, and the next edit after the network returns saves both changes

#### Scenario: Retry writes the pending map now

- **WHEN** the header shows 保存失败, writes succeed again, and the user activates 重试 without making another edit
- **THEN** one write carrying the pending edit starts without waiting for the save delay
- **AND** the header shows 保存中… until that write completes, then 已保存 without a 重试 control

#### Scenario: Retry fails again

- **WHEN** the header shows 保存失败, writes still fail, and the user activates 重试
- **THEN** the header shows 保存失败 with the 重试 control again, and the edit remains in the editor and pending

#### Scenario: Save refused for an ended session

- **WHEN** a save is refused because the session has ended
- **THEN** the header shows 保存失败 with a 重试 control, and the notice `登录已过期，请在新标签页重新登录后继续编辑` with its 重新登录 link is shown beside it
- **AND** after the user signs in again in another tab and activates 重试, the pending map is saved, the header shows 已保存 and the notice disappears

#### Scenario: Only a current successful save clears its failure notice

- **WHEN** the current stable map saves successfully after 保存失败 and no newer edit is pending
- **THEN** the header shows 已保存 and the 重试 control disappears without a manual action
- **AND** a notice unrelated to saving remains unchanged after the same successful save

#### Scenario: An older successful write does not clear a newer failure

- **WHEN** the write carrying a newer edit has failed, and a write that started with an older edit then succeeds
- **THEN** the header keeps showing 保存失败 with the 重试 control
