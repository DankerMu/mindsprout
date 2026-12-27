# node-grow Specification

## Purpose

Let a user expand, reframe, condense or exemplify any single node through one undoable AI session that shares the editor's generation lock and autosave path.

## Requirements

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

### Requirement: Ctrl/Cmd+Enter expands the selected node

With exactly one node selected, Ctrl+Enter (Cmd+Enter on macOS) SHALL start 展开 on that node, under the same enablement as the menu item. With zero or several nodes selected, while text is being edited, or while a session runs, the shortcut SHALL do nothing and raise no error.

#### Scenario: Shortcut on one node

- **WHEN** one node is selected and the user presses Ctrl/Cmd+Enter
- **THEN** a 展开 session starts on that node

#### Scenario: Shortcut while editing

- **WHEN** the user presses Ctrl/Cmd+Enter inside the inline title input
- **THEN** no Grow session starts

#### Scenario: Shortcut with two nodes selected

- **WHEN** two nodes are selected and the user presses Ctrl/Cmd+Enter
- **THEN** no request is sent and no console error is logged

### Requirement: Each action changes only the target's children

A Grow session SHALL change only the target's direct children. The one exception is expanding a collapsed target. The actions SHALL have these effects:

- **展开:** appends 1–7 new children after the existing ones. The model is asked for 3–7.
- **举例:** appends 1–4 new children after the existing ones. The model is asked for 2–4.
- **换个角度:** replaces all of the target's children, with their subtrees, by 1–7 new children. The model is asked for 3–7. On a leaf it creates the first children.
- **精简:** keeps a subset of the existing children in their order, with their subtrees unchanged. It may shorten the text of kept children, and it deletes every other child with its subtree. It never creates a node.

The editor SHALL send the map title and every node's id and text in the forest, and never notes, colours, collapsed flags or positions.

#### Scenario: Expand appends

- **WHEN** the user runs 展开 with the mock on a node with two children
- **THEN** the node has five children, the first two unchanged and in their old order

#### Scenario: Examples appends

- **WHEN** the user runs 举例 with the mock on a node with two children, the first of which has its own child
- **THEN** the node has four children, the existing two keep their exact ids, order and subtrees, and the new `例子 1` and `例子 2` children append after them with fresh ids

#### Scenario: Reframe replaces

- **WHEN** the user runs 换个角度 with the mock on a node with three children, one of which has its own child
- **THEN** the node has exactly the three children `角度 1` to `角度 3`, and none of the old nodes remains in the map

#### Scenario: Condense keeps subtrees

- **WHEN** the user runs 精简 with the mock on a node whose first child has two children
- **THEN** the node has one child reading `精简 1`, which still has the same two children

#### Scenario: Notes stay private

- **WHEN** the target and another node carry notes and the user runs 展开
- **THEN** the request body contains no note text

### Requirement: Nothing changes before the first Grow op

Starting a Grow session SHALL change neither the tree nor the title. When the first op arrives, a collapsed target SHALL first be expanded, and then the op SHALL be applied. Every later op SHALL be dispatched through the map reducer as it arrives.

A session that ends before its first op SHALL leave the map and the undo history unchanged. This covers an error, Stop, and a stream that completes without ops.

#### Scenario: Collapsed target

- **WHEN** the user runs 展开 on a collapsed node with children
- **THEN** the node is expanded and shows its old and new children, and one undo restores both the children and the collapsed state

#### Scenario: Failure before the first op

- **WHEN** the server answers `invalid-output` before any op of a Grow session on a collapsed node
- **THEN** the node stays collapsed, the map is unchanged, and no undo entry exists

### Requirement: A Grow session is one undo step

Everything a Grow session changes SHALL form one undo step, including the target's expansion. One undo SHALL restore the exact pre-session tree, including removed subtrees. Redo SHALL reapply the session. This SHALL hold for completed sessions and for sessions stopped or interrupted after their first op.

#### Scenario: Undo reframe

- **WHEN** a 换个角度 session completes and the user presses Cmd/Ctrl+Z once
- **THEN** the target has its previous children with their subtrees, ids and order

#### Scenario: Undo condense

- **WHEN** a 精简 session deleted two children and shortened one, and the user undoes once
- **THEN** all children are back with their previous texts and subtrees

### Requirement: Condense that keeps everything changes nothing

When a 精简 session completes without any op, the map SHALL be unchanged and no undo entry SHALL be added. The editor SHALL show the notice `精简完成：没有可精简的内容`.

#### Scenario: Keep-all

- **WHEN** the user runs 精简 with the mock on a node whose text is `mock:keep-all`
- **THEN** the map is unchanged, undo has nothing new, and the notice reads `精简完成：没有可精简的内容`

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

### Requirement: Stop, interruption and leaving keep partial Grow results

Stop SHALL abort the request and keep every op already applied. It SHALL close the session as one undo step without a notice. A stream error, or a stream that ends without a terminal event, after ops were applied SHALL keep them and show the `生长中断：` notice. Leaving the editor while a Grow session runs SHALL abort the request, close the session like Stop, and save through the normal save path. After any of these, editing SHALL be unlocked.

#### Scenario: Mid-stream error

- **WHEN** the user runs 精简 on a node whose text is `mock:error-after-1` and the server ends the stream with `provider-error` after one op
- **THEN** that op's change remains and the notice reads `生长中断：AI 服务出错，请稍后重试`

#### Scenario: Stop after the first op

- **WHEN** the user presses Stop after the first Grow op was applied
- **THEN** the applied change remains, editing is unlocked and no notice is shown

#### Scenario: Leaving during Grow

- **WHEN** the user navigates to the library after the first Grow op was applied and while the session runs
- **THEN** the request is aborted, and the map reopened later contains the change applied before leaving

### Requirement: A rejected Grow op reverts the whole session

If the map reducer rejects a streamed Grow op, the editor SHALL do all of the following:

- restore the tree to its pre-session state with no undo entry;
- abort the request and unlock editing;
- show `生长失败：AI 返回的内容无法使用，请重试`.

#### Scenario: Reducer rejection

- **WHEN** a streamed Grow op targets a node that does not exist in the map
- **THEN** the map returns to its pre-session state, undo has nothing new to undo, and the failure notice is shown

### Requirement: Grown content is saved by autosave

Autosave SHALL NOT save the map while a Grow session runs. When the session ends, the map SHALL be saved through the existing autosave path.

#### Scenario: Saved after completion

- **WHEN** a 展开 session completes and the user reloads after the save settles
- **THEN** the reloaded map contains the new children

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
