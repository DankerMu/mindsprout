# notices Specification

## Purpose

Define how the editor presents its notice: one at a time, with a level and at most one action, as an overlay that takes no layout space and never goes away on a timer. Messages that other pages and panels show in place are not part of it.

## Requirements

### Requirement: The editor shows one levelled notice at a time

The editor SHALL show at most one notice at a time; a newly raised notice SHALL replace the one shown. Every notice SHALL have exactly one level, set where the notice is raised:

| level     | notices                                                                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error`   | every failure notice: the failure notices of `topic-generation`, `node-grow` and `text-import`, and a chat failure whenever `chat-panel` shows it as an editor notice |
| `warning` | the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` (`account-auth`); a refused action: `主根不能删除` (`canvas-editing` "Delete selection")       |
| `info`    | `精简完成：没有可精简的内容` (`node-grow`)                                                                                                                            |

The notice SHALL expose its level as the attribute `data-level` and SHALL take its colours from the shared tokens of `ui-foundation` "Semantic colour tokens serve both themes": an `error` notice from the destructive token, a `warning` notice from the warning token, and an `info` notice from the info token, in the light and in the dark theme.

This capability covers the editor's notice only. A message that another page or panel shows in place keeps its place and its presentation.

#### Scenario: A failure notice is an error

- **WHEN** a Generate request fails before any response
- **THEN** the notice `生成失败：网络连接失败，请检查网络后重试` is shown with `data-level="error"`

#### Scenario: Session expiry is a warning

- **WHEN** a save is refused because the session has ended
- **THEN** the notice `登录已过期，请在新标签页重新登录后继续编辑` is shown with `data-level="warning"`

#### Scenario: A refused delete is a warning

- **WHEN** the primary root is selected and the user presses Delete
- **THEN** the notice `主根不能删除` is shown with `data-level="warning"`

#### Scenario: Each level uses its token in both themes

- **WHEN** an `error`, a `warning` and an `info` notice are each shown in the light theme and in the dark theme
- **THEN** the notice's colours are that theme's values of the destructive, the warning and the info token respectively

#### Scenario: An empty condense is information

- **WHEN** a 精简 session completes without any op
- **THEN** the notice `精简完成：没有可精简的内容` is shown with `data-level="info"`

#### Scenario: A new notice replaces the old one

- **WHEN** a notice is shown and a second notice is raised
- **THEN** only the second notice is shown, with the second notice's level

### Requirement: A notice carries at most one action

A notice SHALL carry at most one action. Only two actions exist:

- the 重新登录 link on the session-expiry notice (`account-auth` "Session expiry while editing keeps pending edits");
- 撤销并重试 on a `生成中断：` notice (`editor-chrome` "A generation that failed part-way offers 撤销并重试").

Every other notice SHALL carry no action. The 关闭提示 control ("The notice is an alert with a dismiss control") is not an action in this sense.

#### Scenario: Session-expiry notice

- **WHEN** the session-expiry notice is shown
- **THEN** it holds the 重新登录 link and no 撤销并重试

#### Scenario: Interrupted generation

- **WHEN** the notice `生成中断：AI 服务出错，请稍后重试` is shown right after the generation failed
- **THEN** it holds 撤销并重试 and no 重新登录 link

#### Scenario: Notice without an action

- **WHEN** the notice `生长失败：生成超时，请重试` is shown
- **THEN** it holds neither a 重新登录 link nor 撤销并重试

### Requirement: The notice is an overlay that takes no layout space

The notice SHALL be drawn as a fixed overlay at the top of the editor, using the shared notice component (`ui-foundation`). It SHALL take no layout space: the header, the canvas and the panels SHALL keep their position and size when a notice appears, is replaced or goes.

#### Scenario: The canvas does not move

- **WHEN** a notice appears over an open map and is then dismissed
- **THEN** the canvas area and every node on screen have the same position and size before the notice, while it is shown and after it is gone

### Requirement: A notice never disappears on a timer

A notice SHALL stay until the user dismisses it, another notice replaces it, or the capability that raised it clears it. The passing of time alone SHALL NOT remove it.

#### Scenario: Notice stays without interaction

- **WHEN** a notice is shown, no other notice is raised, the user does nothing and one minute passes
- **THEN** the notice is still shown

#### Scenario: Cleared by the capability that raised it

- **WHEN** the session-expiry notice is shown, and the current stable map then saves successfully with no newer edit pending
- **THEN** no notice is shown, without a manual close action

### Requirement: The notice is an alert with a dismiss control

The notice SHALL have `role="alert"` and SHALL hold a control whose accessible name is 关闭提示. Activating that control SHALL remove the notice.

#### Scenario: Dismiss

- **WHEN** the notice `生成失败：网络连接失败，请检查网络后重试` is shown and the user activates 关闭提示
- **THEN** no notice is shown

#### Scenario: Alert role

- **WHEN** a notice is shown
- **THEN** it is exposed with `role="alert"` and contains the control named 关闭提示
