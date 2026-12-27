## Why

MV16 found keyboard focus on the page body while a confirmed restore kept the version dialog open with every button disabled. Keyboard users lose their place while the editor is locked.

## What Changes

Keep focus in 版本历史 throughout the pending restore. Retain the existing request, cancellation and completion rules.

## Capabilities

### Modified Capabilities

- `map-versions` requires keyboard focus to remain inside the modal version history during a restore.

## Impact

- Issue type: bugfix (#1026).
- Fixture level: compact, as suggested. The change is local to the version dialog and needs no separate design.
- Blast radius: keyboard navigation from the desktop header and the narrow overflow menu.
- Selected risk packs: concurrency / ordering, error handling, documentation.
- Evidence floor: a failing held-restore browser assertion before the fix, then a passing browser check in both themes, component tests and a release note.
