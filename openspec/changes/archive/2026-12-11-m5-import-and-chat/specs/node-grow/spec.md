## MODIFIED Requirements

### Requirement: Grow is offered on any single node

The node context menu SHALL contain an `AI 生长` submenu with four items, in this order: 展开, 换个角度, 精简, 举例. 展开 SHALL show the shortcut `Ctrl/Cmd+Enter`. Each item SHALL act on the right-clicked node, whether it is a tree node, the primary root or a floating root.

On a collapsed target, the top-level collapse toggle SHALL use the accessible name 展开子节点 while the Grow child remains 展开, so both operations are uniquely locatable. Choosing 展开子节点 SHALL restore existing descendants without starting Grow. Choosing `AI 生长 → 展开` SHALL start exactly one expand session, restore the existing descendants, and append new children under the existing Grow contract.

The submenu SHALL be disabled in any of these cases:

- more than one node is selected;
- an AI session (Generate, Grow, Import or Chat) is running;
- an earlier AI request in this editor visit answered `ai-unavailable`.

精简 SHALL also be disabled when the target has fewer than two children. 换个角度, 展开 and 举例 SHALL be enabled on leaves.

#### Scenario: Submenu on a leaf

- **WHEN** the user right-clicks a node without children while nothing else is selected
- **THEN** the `AI 生长` submenu offers 展开, 换个角度 and 举例 enabled, and 精简 disabled

#### Scenario: Submenu on the primary root

- **WHEN** the user right-clicks the primary root that has three children
- **THEN** all four Grow items are enabled

#### Scenario: Floating root

- **WHEN** the user right-clicks a floating root and chooses 展开
- **THEN** the new children appear under that floating root

#### Scenario: Multi-node selection

- **WHEN** two nodes are selected and the user right-clicks one of them
- **THEN** the `AI 生长` submenu is disabled

#### Scenario: AI unavailable

- **WHEN** an earlier AI request in this editor visit answered `ai-unavailable`
- **THEN** the `AI 生长` submenu is disabled for the rest of the visit

#### Scenario: Collapsed target distinguishes Grow from expanding children

- **WHEN** a collapsed target with existing descendants exposes both its collapse toggle and the `AI 生长` submenu
- **THEN** 展开子节点 and 展开 each have exactly one accessible menuitem, choosing 展开子节点 restores the descendants with zero Grow requests, and choosing `AI 生长 → 展开` on the collapsed target starts exactly one successful expand session that restores the descendants and appends the expected new children

### Requirement: Generation and Grow share one session lock

At most one AI session, Generate, Grow, Import or Chat, SHALL run at a time. While a Grow session runs, the editor SHALL refuse every tree change other than the session's own ops, as it does during Generate: creating, deleting, moving, recolouring, editing text or notes, undo and redo. Shortcuts, menus, drag and toolbar controls SHALL do nothing and raise no error. Panning, zooming and selection SHALL remain available. The Stop control SHALL be visible for the whole session.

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

## ADDED Requirements

### Requirement: Grow failure notices use fixed texts

Grow failures SHALL show a notice built from this table:

| code             | text                              |
| ---------------- | --------------------------------- |
| `timeout`        | `生成超时，请重试`                |
| `provider-error` | `AI 服务出错，请稍后重试`         |
| `invalid-output` | `AI 返回的内容无法使用，请重试`   |
| `refused`        | `AI 拒绝了这个请求，请换一个节点` |
| `network`        | `网络连接失败，请检查网络后重试`  |
| `too-large`      | `导图太大，无法发送给 AI`         |

The prefix SHALL be `生长失败：` when no op was applied, and `生长中断：` when ops were applied. When the failing provider is the user's own configuration (stream error `source: "user"`), the notice SHALL end with the suffix `（使用的是你在设置页配置的模型，请检查设置）`.

The following server answers have their own handling. In each of them the map SHALL be unchanged and no undo entry SHALL be added:

- `ai-unavailable`: the notice SHALL read `生长失败：AI 未配置`. For the rest of the editor visit, the Grow submenu SHALL be disabled, the shortcut SHALL do nothing, and the topic form SHALL show `AI 未配置`.
- `provider-settings-unavailable`: the notice SHALL read `生长失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置`.
- `unauthenticated`: the editor SHALL show the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` without navigating.

#### Scenario: AI unavailable on a populated map

- **WHEN** the user runs 展开 on a map with several nodes and the server answers 503 `ai-unavailable`
- **THEN** the notice reads `生长失败：AI 未配置`, the map is unchanged, and the `AI 生长` submenu is disabled afterwards

#### Scenario: Grow timeout

- **WHEN** a Grow stream ends with an `error` event `timeout` before any op
- **THEN** the notice reads `生长失败：生成超时，请重试` and the map is unchanged

#### Scenario: Refusal

- **WHEN** the user runs 展开 on a node whose text is `mock:refused`
- **THEN** the notice reads `生长失败：AI 拒绝了这个请求，请换一个节点` and the map is unchanged

#### Scenario: Map too large

- **WHEN** the user runs 展开 and the server answers 413 `too-large`
- **THEN** the notice reads `生长失败：导图太大，无法发送给 AI` and the map is unchanged

#### Scenario: User provider error

- **WHEN** a Grow stream ends with an `error` event `provider-error` and `source: "user"` before any op
- **THEN** the notice reads `生长失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）`

## REMOVED Requirements

### Requirement: Grow notices use fixed texts

**Reason**: Its `quota-exceeded` notice and the scenario `Quota exceeded` belong to the removed daily quota (design D2). OpenSpec refuses a MODIFIED block that drops a scenario, so the requirement is replaced under a new header.
**Migration**: See "Grow failure notices use fixed texts", which keeps the code table, the prefixes, the user-source suffix and the `ai-unavailable`, `provider-settings-unavailable` and `unauthenticated` handling unchanged, without the quota notice.
