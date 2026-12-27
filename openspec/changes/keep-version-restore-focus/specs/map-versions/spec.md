## ADDED Requirements

### Requirement: Version history retains focus while restoring

After the restore confirmation closes and until the restore settles, keyboard focus SHALL remain inside 版本历史, including while a save is being flushed or the request is queued. This applies at every width even when every button is disabled. All restrictions and completion outcomes in "A restore in flight holds the dialog" SHALL still apply.

#### Scenario: Confirm and wait with no enabled buttons

- **WHEN** a user confirms 恢复 from the desktop or narrow editor and the save or restore is held
- **THEN** focus is in 版本历史 after confirmation closes and remains there after Tab, Shift+Tab, Escape and clicks outside the dialog
- **AND** the status remains readable, all restore and close controls remain disabled, and no second restore or AI action starts

#### Scenario: Recovery after a failed restore

- **WHEN** a restore fails without ending the session
- **THEN** the dialog stays open with its failure message and keyboard users can reach the retry and close controls

#### Scenario: Cancellation and closing outcomes

- **WHEN** a user cancels confirmation instead of restoring
- **THEN** the version list stays available and no restore is sent
- **AND** on a later confirmation that succeeds or reports an expired session, the dialog closes and focus returns to 版本 on desktop or 更多 in the narrow header. After session expiry, the 重新登录 link remains keyboard accessible
