# ui-foundation Specification

## Purpose

Give every screen one shared visual layer: one vendored component set and one set of semantic colour tokens, held to the same quality gates as every other file under `src/`, with no CSS Module beside it.

## Requirements

### Requirement: Shared controls come from one vendored component set

The app's shared controls SHALL be vendored components of one component set: button, input, dialog, confirmation dialog, menu, drawer, notice and loading indicator. Every vendored component SHALL be of the single flavour that the repository's component configuration records; a component of another flavour SHALL NOT be added. Vendored component files SHALL live in `src/components/ui/` under the file names the component set's generator gives them.

#### Scenario: A new shared control follows the recorded flavour

- **WHEN** a change adds a vendored component
- **THEN** the component is of the flavour recorded in the repository's component configuration, and its file is in `src/components/ui/` under its generated name

#### Scenario: Confirmations share one control

- **WHEN** the settings page asks to confirm 清除配置, the admin page asks to confirm a password reset, and the chat panel asks to confirm 清空对话
- **THEN** the three confirmations are the same vendored confirmation dialog

### Requirement: The shared confirmation dialog behaves the same everywhere

Every confirmation that uses the shared confirmation dialog SHALL behave as stated here: 清除配置 (`provider-settings` "Settings page"), 重置密码 (`account-admin` "Admin password reset") and 清空对话 (`chat-panel` "清空对话 clears the map's history after confirmation"). The question and the name of the confirming button are the calling capability's.

- **Modal.** While the dialog is open, the page outside it SHALL NOT be operable, and Tab and Shift+Tab SHALL keep keyboard focus inside the dialog. The dialog SHALL open with keyboard focus inside it.
- **Two buttons.** The dialog SHALL offer exactly the confirming button and 取消, and no other close control.
- **Cancelling.** 取消 and Escape SHALL close the dialog, SHALL send no request and SHALL change nothing. Keyboard focus SHALL then return to the control that opened the dialog.
- **A press outside.** A press outside the dialog SHALL NOT close it and SHALL send nothing.
- **Confirming.** The confirming button SHALL close the dialog and run the confirmed action exactly once. Where keyboard focus goes after a confirmation is not pinned by this requirement.

#### Scenario: Escape cancels

- **WHEN** a user with a stored configuration presses `清除配置` on the settings page and presses Escape in the dialog
- **THEN** the dialog closes, no request is sent, the stored configuration is unchanged, and keyboard focus is on `清除配置`

#### Scenario: 取消 returns focus to the opening control

- **WHEN** the administrator chooses 重置密码 for `alice` and chooses 取消 in the dialog
- **THEN** the dialog closes, no reset request is sent, and keyboard focus is on alice's 重置密码 control

#### Scenario: A press outside keeps the dialog open

- **WHEN** the 清空对话 confirmation is open and the user presses the page outside the dialog
- **THEN** the dialog is still open, no request is sent, and nothing outside the dialog reacted to the press

#### Scenario: Focus stays inside the dialog

- **WHEN** a confirmation is open and the user presses Tab as many times as the page has focusable controls
- **THEN** keyboard focus is inside the dialog when it opens and after every Tab

#### Scenario: Confirming runs the action once

- **WHEN** a confirmation is open and the user activates the confirming button
- **THEN** the dialog closes and the confirmed request is sent exactly once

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

- background, foreground, muted, border, ring, primary, destructive, info and warning;
- the six node colours red, orange, yellow, green, blue and purple, each with its own foreground.

The destructive, warning and info tokens colour the three notice levels (`notices` "The editor shows one levelled notice at a time").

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
