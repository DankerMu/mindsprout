## Purpose

Give every screen one shared visual layer: one vendored component set and one set of semantic colour tokens, held to the same quality gates as every other file under `src/`, with no CSS Module beside it.

## ADDED Requirements

### Requirement: Shared controls come from one vendored component set

The app's shared controls SHALL be vendored components of one component set: button, input, dialog, confirmation dialog, menu, drawer, notice and loading indicator. Every vendored component SHALL be of the single flavour that the repository's component configuration records; a component of another flavour SHALL NOT be added. Vendored component files SHALL live in `src/components/ui/` under the file names the component set's generator gives them.

#### Scenario: A new shared control follows the recorded flavour

- **WHEN** a change adds a vendored component
- **THEN** the component is of the flavour recorded in the repository's component configuration, and its file is in `src/components/ui/` under its generated name

#### Scenario: Two screens share one control

- **WHEN** the settings page asks to confirm 清除配置 and the admin page asks to confirm a password reset
- **THEN** both confirmations are the same vendored confirmation dialog

### Requirement: Every operable control uses the shared layer

Every control a user can operate, on every screen, SHALL be a vendored component or be styled with the shared colour tokens ("Semantic colour tokens serve both themes"). The screens are the sign-in page, the registration page, the library, the editor with its header, toolbar, menus, panels and dialogs, the settings page, the admin page, the not-found page and the status pages. A control whose behaviour is unchanged SHALL keep its role and its accessible name when it moves to the shared layer.

#### Scenario: No control is left outside the shared layer

- **WHEN** each screen named above is shown in the light theme and in the dark theme
- **THEN** every button, input, link, menu, dialog and drawer on it is a vendored component or takes its colours from the shared tokens

#### Scenario: Role and name survive the move

- **WHEN** the library and the editor are shown
- **THEN** 新建导图 is a button with that accessible name, and 返回导图列表 is a link with that accessible name targeting `/`

### Requirement: Semantic colour tokens serve both themes

The global stylesheet SHALL define one set of semantic colour tokens, each with a value for the light theme and a value for the dark theme:

- background, foreground, muted, border, ring, primary and destructive;
- the six node colours red, orange, yellow, green, blue and purple, each with its own foreground.

Components SHALL take every colour from a token. A raw colour value outside the global stylesheet is a review finding; no automated check covers it. The six node colour tokens SHALL keep the names stored maps use, so a stored map needs no change.

#### Scenario: Each token has two values

- **WHEN** the global stylesheet is inspected
- **THEN** every token listed above has a light value and a dark value

#### Scenario: A stored node colour in both themes

- **WHEN** a map stored with a node whose colour is `red` is opened in the light theme and then in the dark theme
- **THEN** the node is drawn with that theme's red token and red foreground each time, and the stored map is unchanged

#### Scenario: Raw colour in a component

- **WHEN** a component file under `src/` other than the global stylesheet holds a raw colour value
- **THEN** review reports it as a finding

### Requirement: Vendored components pass every quality gate without exemption

A vendored component file is a source file under `src/`. Each one SHALL be subject to the same gates as every other source file there: the paired-test gate, the 90% per-file line, branch and function coverage gate, the unused-export gate and the duplicate-code gate. No exemption, exclusion or allowlist entry SHALL be added for a vendored file.

- A vendored file SHALL hold only the parts and variants the app uses.
- Its paired test SHALL render every variant the file exports and SHALL exercise the control's keyboard behaviour through the DOM.
- A vendored file below the coverage gate SHALL be trimmed further, not exempted.
- A vendored component SHALL enter the repository with the first screen that uses it, never ahead of use.

#### Scenario: Vendored file without a paired test

- **WHEN** a vendored component file is added under `src/` without its paired test
- **THEN** the paired-test gate fails

#### Scenario: Vendored file below the coverage gate

- **WHEN** a vendored component file has less than 90% line, branch or function coverage
- **THEN** the coverage gate fails, and the file is trimmed to what the app uses instead of being excluded

#### Scenario: Unused vendored export

- **WHEN** a vendored component file exports a part that no screen uses
- **THEN** the unused-export gate fails

#### Scenario: No exemption exists

- **WHEN** the configuration of the paired-test, coverage, unused-export and duplicate-code gates is inspected
- **THEN** no entry excludes or exempts a vendored component file

### Requirement: No CSS Module exists under src

No `*.module.css` file SHALL exist under `src/`. `naming-guard` "CSS Modules under src are rejected" keeps new ones out.

#### Scenario: The source tree holds no CSS Module

- **WHEN** the files under `src/` are listed
- **THEN** none is named `*.module.css`
