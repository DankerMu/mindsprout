## MODIFIED Requirements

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
