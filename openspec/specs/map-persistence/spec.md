# map-persistence Specification

## Purpose

Maps persist across page reloads and browser restarts in the signed-in user's cloud account, are saved automatically and read back exactly, and use a versioned envelope shared between browser and server.

## Requirements

### Requirement: Autosave after every change

After a stable map change, the application SHALL schedule a write to the signed-in user's cloud map store 500 ms after the last such change; each subsequent change SHALL restart the timer. Ops inside an open undo group (for example a node being created and named) count from when the group closes: their result is written only once the group ends, and never if the group is cancelled. A pending save SHALL be flushed on `pagehide` as a best-effort attempt. The flush request SHALL be allowed to outlive the page whenever its body fits the browser's keep-alive limit; a larger body is sent as an ordinary request. A reload MAY lose all pending changes since the last successful save, including edits older than 500 ms during continuous editing; the debounce interval SHALL NOT be represented as an upper bound on pending-edit age (design D7 of `m1-canvas`).

#### Scenario: Reload after edits

- **WHEN** the user adds three nodes, waits one second, and reloads `/maps/<id>`
- **THEN** the three nodes are present with the same text, parents and order

#### Scenario: Edits older than the save window survive reload

- **WHEN** the user renames a node, waits 600 ms, renames another node and reloads within 100 ms of the second rename
- **THEN** the first rename is present after reload

#### Scenario: Rapid edits coalesce

- **WHEN** ten ops are dispatched within 200 ms
- **THEN** at most one write hits the store after the burst, and it contains the result of all ten ops

#### Scenario: Continuous edits restart the save delay

- **WHEN** under a controlled clock, stable edits occur at 0, 400 and 800 ms after the last successful save, without an explicit flush
- **THEN** advancing to 1299 ms starts no debounced write; advancing to 1300 ms starts one write

#### Scenario: Opening a map is not an edit

- **WHEN** a map is opened in the editor and no op is applied
- **THEN** nothing is written and its stored `updatedAt` is unchanged

#### Scenario: Unnamed new node is not saved

- **WHEN** a node created with Tab is still being named and a save or a `pagehide` flush runs
- **THEN** the written map does not contain the unnamed node, and every edit made before the Tab is in it

#### Scenario: Flush outlives the page

- **WHEN** a pending map whose serialised save body is at most 60,000 bytes is flushed on `pagehide`
- **THEN** the save request is issued as a keep-alive request; a larger body is issued as an ordinary request

### Requirement: Saves stamp updatedAt

Every save and every rename SHALL set `updatedAt` to the current time in the application layer before writing; the repository SHALL store the map as given and the reducer SHALL never touch `updatedAt`.

A version restore (`map-versions` "A restore replaces the map's roots in one transaction") is the one write of a map that does not go through the editor's save. For it the server SHALL set `updatedAt` to its own time; the editor SHALL stamp nothing and send no save, and takes `updatedAt` with the restored map from the restore's answer.

#### Scenario: Save stamps updatedAt

- **WHEN** a map with `updatedAt` T0 receives an op and the autosave fires
- **THEN** the stored map's `updatedAt` is later than T0 and its `roots` equal the editor state

#### Scenario: Restore stamps updatedAt on the server

- **WHEN** a map whose stored `updatedAt` is T0 is restored to a version at the later server time T1
- **THEN** the stored map's `updatedAt` is T1, the map in the editor carries T1 from the restore's answer, and the editor sent no save

### Requirement: Persisted shape is versioned

Each stored map SHALL be held, and transferred between browser and server, as `{ schemaVersion, map }`. The current version is 1. `map` is the client `MindMap`, and its owner is a server-side attribute that never appears in `map`. A reader meeting a higher version SHALL refuse to load it with `UnsupportedSchemaVersionError`, and the editor SHALL report the version instead of partially loading.

#### Scenario: Future version

- **WHEN** the store holds the requested map with `schemaVersion: 2`
- **THEN** reading it throws `UnsupportedSchemaVersionError`, opening that map shows "此导图由更新版本创建", and no data is modified

### Requirement: Floating roots and node attributes round-trip

Positions of floating roots, collapsed flags, colors and notes SHALL be stored and restored without loss.

#### Scenario: Floating root round-trip

- **WHEN** a floating root at (300, 200) with a collapsed child carrying a note is saved and the map is reopened
- **THEN** the root is at (300, 200), the child is collapsed and its note text is identical

### Requirement: Same-session persistence operations retain invocation order

Within one browser document session, the HTTP map repository SHALL preserve mutation invocation order and SHALL NOT let a later read bypass an earlier pending mutation. An idle `put` SHALL invoke fetch synchronously. When an earlier operation is pending, later operations SHALL wait for it to settle; a rejected operation SHALL NOT prevent later queued operations from running. Every deferred operation SHALL retain its adapter's Session binding and follow account-auth "Deferred map operations remain bound to the invoking account"; queue release SHALL NOT bypass that account check. Cross-device editing remains last-write-wins, and unload delivery remains best-effort.

#### Scenario: An older save cannot overwrite a newer edit or rename

- **WHEN** an older PUT is held before its backing-store mutation, a newer PUT for the same map is invoked, and the older PUT is then released
- **THEN** the newer PUT does not reach the backing store before the older operation settles, and a subsequent read returns the newer map

#### Scenario: A delayed save cannot resurrect a deleted map

- **WHEN** a PUT is held before its backing-store mutation, deletion of that map is invoked, and the PUT is then released
- **THEN** deletion runs after the PUT and a subsequent read reports the map as absent

#### Scenario: Navigation reads wait for a flushed mutation

- **WHEN** a PUT is held before its backing-store mutation and a list or get is invoked through the same session repository
- **THEN** the read waits for the PUT instead of returning stale pre-write state

#### Scenario: A failed operation does not poison the session queue

- **WHEN** a queued predecessor rejects and a later mutation is pending
- **THEN** the later mutation still runs and retains the existing error taxonomy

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

### Requirement: Cloud map-persistence purpose remains current

The `map-persistence` capability SHALL summarize maps as saved automatically and read back exactly in the signed-in user's cloud account, with a versioned envelope shared between browser and server. It SHALL NOT describe cloud sync as future work.

#### Scenario: Reader inspects the persistence summary

- **WHEN** a reader inspects the `map-persistence` Purpose
- **THEN** it states that maps survive reloads and browser restarts in the signed-in user's cloud account, are saved automatically and read back exactly, and use a versioned envelope shared between browser and server
- **AND** no requirement or scenario is changed by that summary correction

### Requirement: Browser save evidence waits for the stored record

Browser tests that prove an edit **was saved** SHALL NOT do it by reading the signed-in user's stored record once after a fixed delay. They SHALL either wait until the stored record matches the expected map, bounded by the assertion timeout, or read it once after an event that orders the read after the write, such as an observed completed save response or a reload whose editor already shows the edit. Tests that prove an edit was **not** saved SHALL keep waiting past the 500 ms debounce before asserting the stored record is unchanged. User-facing waits named by a scenario (such as waiting one second before reloading, or 600 ms between renames) SHALL be kept.

#### Scenario: Saved edit is proven after a slow write

- **WHEN** a node is created and named, and the browser's map write reaches the server later than 600 ms after naming
- **THEN** the save proof still passes once the stored record contains the named node, and fails if no write containing it arrives within the assertion timeout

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
