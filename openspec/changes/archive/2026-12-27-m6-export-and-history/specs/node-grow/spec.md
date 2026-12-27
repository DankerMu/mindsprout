## MODIFIED Requirements

### Requirement: Generation and Grow share one session lock

At most one AI session, Generate, Grow, Import or Chat, SHALL run at a time. While a Grow session runs, the editor SHALL refuse every tree change other than the session's own ops, as it does during Generate: creating, deleting, moving, recolouring, editing text or notes, undo and redo. Menus, drag, toolbar controls and the shortcuts that edit the tree SHALL do nothing and raise no error. Ctrl/Cmd+/ is not a tree-editing shortcut: it opens and closes the chat panel during a session (`editor-shortcuts` "Ctrl/Cmd+/ opens and closes the chat panel"). Panning, zooming and selection SHALL remain available. The Stop control SHALL be visible for the whole session.

#### Scenario: Edit refused during Grow

- **WHEN** the user presses Tab or Delete while a Grow session runs
- **THEN** the tree changes only by streamed ops and no console error is logged

#### Scenario: Second Grow refused

- **WHEN** a Grow session runs and the user chooses 举例 on another node
- **THEN** no second request is sent

#### Scenario: Generate refused during Grow

- **WHEN** a Grow session runs and the user attempts to submit Generate
- **THEN** no Generate request is sent and the map, title, history and session state are unchanged except for the active Grow stream

#### Scenario: Grow refused during Generate

- **WHEN** a Generate session runs and the user attempts Grow on any node
- **THEN** no Grow request is sent and the map, title, history and session state are unchanged except for the active Generate stream

#### Scenario: Grow refused during import

- **WHEN** an Import session runs and the user attempts Grow on any node, by the `AI 生长` submenu or by Ctrl/Cmd+Enter
- **THEN** no Grow request is sent and the map, title, history and session state are unchanged except for the active Import stream

#### Scenario: Grow refused during chat

- **WHEN** a Chat session runs and the user attempts Grow on any node, by the `AI 生长` submenu or by Ctrl/Cmd+Enter
- **THEN** no Grow request is sent and the map, title, history and session state are unchanged except for the active Chat stream
