## ADDED Requirements

### Requirement: CSS Modules under src are rejected

The naming guard SHALL reject an added or renamed path under `src/` whose file name ends with `.module.css`. It SHALL reach this verdict at both of its enforcement points: for a staged path at commit time, and for a single path argument at write time ("Write-time checks judge repository paths like commits"). It SHALL accept a stylesheet outside `src/`, whatever its name, and SHALL accept `src/app/globals.css`.

#### Scenario: Staged CSS Module under src

- **WHEN** `src/components/editor/EditorView.module.css` or `src/x.module.css` is staged
- **THEN** the guard rejects it as a CSS Module under `src/`

#### Scenario: CSS Module under src at write time

- **WHEN** the write-time hook passes `<repo>/src/components/x.module.css`
- **THEN** the guard exits 2

#### Scenario: Stylesheet outside src

- **WHEN** `docs/x.module.css` or `e2e/fixtures/page.css` is staged
- **THEN** the guard accepts it

#### Scenario: Global stylesheet

- **WHEN** `src/app/globals.css` is staged, or the write-time hook passes `<repo>/src/app/globals.css`
- **THEN** the guard accepts it
