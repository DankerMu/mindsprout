## MODIFIED Requirements

### Requirement: Tree editing is locked while generating

While a generation runs, the editor SHALL refuse every tree change other than the generation's own ops: creating, deleting, moving, recolouring, editing text or notes, undo and redo. Menus, drag, toolbar controls and the shortcuts that edit the tree SHALL do nothing and raise no error. Ctrl/Cmd+/ is not a tree-editing shortcut: it opens and closes the chat panel during a session (`editor-shortcuts` "Ctrl/Cmd+/ opens and closes the chat panel"). Panning, zooming and selection SHALL remain available.

#### Scenario: Shortcut ignored during generation

- **WHEN** the user presses Tab or Cmd/Ctrl+Z while a generation runs
- **THEN** the tree changes only by streamed ops and no console error is logged

#### Scenario: Pan during generation

- **WHEN** the user pans the canvas while a generation runs
- **THEN** the viewport moves and the generation continues
