## MODIFIED Requirements

### Requirement: Topic input appears only on an empty map

For initial creation, the editor SHALL show a form with two modes, 主题 and 粘贴文本, while the map is empty, meaning the primary root has no children and the map has no floating roots. The form SHALL open in the 主题 mode, which shows a topic input with a Generate action. The 粘贴文本 mode offers either pasted text or 选择文件 under `text-import`. The separate 重新生成 command uses `tree-regeneration`. None of the initial form's live tree updates, default-title rename, partial results or 撤销并重试 offer apply to a candidate.

- **Enablement.** Generate SHALL be enabled only when the trimmed topic is 1–200 UTF-16 code units long and no AI session (Generate, Grow, Import or Chat) is running.
- **While a session runs.** The inputs SHALL be read-only, and neither Generate nor 导入 SHALL be offered.
- **Leaving the empty state.** The form, in either mode, SHALL disappear as soon as the map is no longer empty.
- **Stop.** A Stop control, separate from the form, SHALL be visible for the whole generation, including after the first op.
- **Manual editing.** Manual editing of an empty map SHALL remain available while no session, material preparation, modal or confirmation is active.

#### Scenario: New map

- **WHEN** a user opens a newly created map
- **THEN** the form is shown in the 主题 mode with the topic input and Generate action visible, and the 粘贴文本 mode can be chosen

#### Scenario: Non-empty map

- **WHEN** the primary root has a child or a floating root exists
- **THEN** the form is not shown in either mode

#### Scenario: Invalid topic cannot be submitted

- **WHEN** the input is blank or its trimmed text exceeds 200 code units
- **THEN** Generate is disabled and no request is sent

#### Scenario: Double submit

- **WHEN** the user submits a topic and submits again before the first op arrives
- **THEN** exactly one request is sent

#### Scenario: Grow on an empty root

- **WHEN** the user runs 展开 on the primary root of an empty map
- **THEN** Generate is not offered while that session runs, and the form disappears once the first children appear

#### Scenario: Import from the empty-canvas form

- **WHEN** the user starts an import from the 粘贴文本 mode
- **THEN** Generate is not offered while that session runs, and the form disappears once the first children appear

#### Scenario: Chat on an empty map

- **WHEN** a Chat session runs on an empty map
- **THEN** neither Generate nor 导入 is offered until the session ends

#### Scenario: A candidate uses no creation form

- **WHEN** a user invokes 重新生成 on a populated map
- **THEN** the candidate has its own source dialog and the initial empty-canvas form stays absent
