# empty-states Specification

## Purpose

Say how to start on the three screens that are otherwise empty: the library with no maps, the canvas of an empty map and the chat panel with no history. The guides are static text and a few controls, shown by their conditions alone.

## Requirements

### Requirement: The library with no maps shows a start guide

When the map list has been read and holds no map, the home page SHALL show a start guide made of:

- the heading `还没有导图`;
- the sentence `输入一个主题，AI 会生成一张导图骨架；也可以从空白导图开始手动编辑。`;
- the page's one 新建导图 button, in the primary variant of the shared button (`ui-foundation` "Shared controls come from one vendored component set").

The guide is the empty-state message that `map-library` "List maps" requires. The guide SHALL add no second button: the page SHALL hold exactly one 新建导图 button, with or without maps, and what it does is defined by `map-library` "Create a map".

The heading and the sentence SHALL NOT be shown while the list is loading (`page-states` "Pending content uses one loading presentation"), when the list could not be read (`page-states` "Status pages share one layout"), or when the list holds at least one map.

#### Scenario: Library with no maps

- **WHEN** a signed-in user who has no maps opens `/` and the list has arrived
- **THEN** the page shows the heading `还没有导图`, the sentence `输入一个主题，AI 会生成一张导图骨架；也可以从空白导图开始手动编辑。` and exactly one button named 新建导图, which is the shared button in its primary variant

#### Scenario: Library with a map

- **WHEN** a signed-in user who has one map opens `/`
- **THEN** neither the heading `还没有导图` nor the sentence is shown, and the page still holds exactly one button named 新建导图

#### Scenario: List still loading

- **WHEN** the map list has not arrived yet
- **THEN** `正在加载导图…` is shown, and neither the heading `还没有导图` nor the sentence is shown

#### Scenario: List could not be read

- **WHEN** the map list cannot be read
- **THEN** `无法读取导图列表` is shown, and neither the heading `还没有导图` nor the sentence is shown

#### Scenario: Deleting the last map brings the guide

- **WHEN** the library lists one map and the user deletes it and confirms
- **THEN** the heading `还没有导图` and the sentence are shown

### Requirement: The empty canvas shows a start guide beside the topic form

While the map is empty, the condition under which `topic-generation` "Topic input appears only on an empty map" shows its form (the primary root has no children and the map has no floating roots), the editor SHALL show a start guide beside that form. The guide SHALL hold the heading `开始方式` and, in this order, a list of three lines:

1. `输入主题，AI 生成导图骨架`
2. `粘贴文本，AI 提炼成导图`
3. `按 Tab 给根节点添加子节点，手动搭建`

The three lines are text, not controls.

**AI not configured.** While the editor is in the AI-unavailable state (`ai-availability` "The editor asks for the AI status once when it opens a map", or an AI request of this editor visit that answered `ai-unavailable`), the guide SHALL hold, in this order:

1. the heading `开始方式`;
2. the line `按 Tab 给根节点添加子节点，手动搭建`;
3. a link named 去模型设置 whose target is the settings page `/settings`.

The two AI lines SHALL be absent. The guide itself SHALL NOT show the text `AI 未配置`: the topic form's own `AI 未配置` (`topic-generation` "Generation failure notices use fixed texts") is the only such text beside it. The guide SHALL change to this variant as soon as the state is set.

**Leaving and returning.** The guide SHALL leave with the form: it SHALL NOT be shown once the map is no longer empty, and it SHALL be shown again whenever the map is empty again. While an AI session runs on an empty map the form stays, and so does the guide.

#### Scenario: Newly created map

- **WHEN** a user opens a newly created map and AI is available
- **THEN** beside the topic form the editor shows the heading `开始方式` and the lines `输入主题，AI 生成导图骨架`, `粘贴文本，AI 提炼成导图` and `按 Tab 给根节点添加子节点，手动搭建`, in that order, and no link named 去模型设置

#### Scenario: Map that is not empty

- **WHEN** a user opens a map whose primary root has a child, and another map that has a floating root
- **THEN** neither map shows the heading `开始方式`

#### Scenario: The guide leaves with the form

- **WHEN** the guide is shown and the user adds a child to the primary root with Tab and names it
- **THEN** neither the topic form nor the heading `开始方式` is shown

#### Scenario: The guide returns when the map is empty again

- **WHEN** the user adds and names a child of the primary root on an empty map, and then undoes once
- **THEN** the guide is not shown while the child exists, and is shown again with the topic form after the undo

#### Scenario: The guide stays until the first op of a generation

- **WHEN** the user submits a topic on an empty map and the first op has not arrived, and then the first op arrives
- **THEN** the guide is shown before the first op and not shown after it

#### Scenario: AI not configured when the map opens

- **WHEN** a user opens a newly created map and the AI status answers `{ "available": false }`
- **THEN** the guide shows the heading `开始方式`, then `按 Tab 给根节点添加子节点，手动搭建`, then a link named 去模型设置 whose target is `/settings`
- **AND** neither `输入主题，AI 生成导图骨架` nor `粘贴文本，AI 提炼成导图` is shown, and the guide holds no `AI 未配置` text: the topic form beside it shows the only one

#### Scenario: AI found unconfigured by a request

- **WHEN** the guide shows its three lines, the user submits a topic and the server answers 503 `ai-unavailable`
- **THEN** the guide no longer shows its first two lines, shows `按 Tab 给根节点添加子节点，手动搭建` followed by the link 去模型设置, and shows no `AI 未配置` text of its own

### Requirement: The chat panel with no history suggests three messages

The open chat panel SHALL show a guide while all of these hold:

- the newest page of the map's history has been read (`chat-panel` "The stored history loads when the panel first opens for a map");
- the panel's list holds no entry: no turn and no summary divider;
- no chat turn is pending;
- the editor is not in the AI-unavailable state (`chat-panel` "The panel shows when AI is unavailable").

The guide SHALL hold the label `可以这样问：` and, in this order, three buttons named:

1. `总结这张导图的要点`
2. `这张导图还缺哪些方面？`
3. `把选中的节点展开成三个子节点`

Activating a button SHALL replace the text of the message input with the button's own text, whatever the input held, and SHALL move keyboard focus to the message input. It SHALL NOT send a chat request; the user sends the message as `chat-panel` "Sending a message starts a chat session" defines.

The three buttons SHALL be disabled whenever the message input is disabled, and enabled whenever it is not. `chat-panel` "Chat shares the AI session lock" disables the input while any AI session runs.

The guide SHALL NOT be shown while the history read is pending, after the read failed, while the editor is in the AI-unavailable state, or once the list holds an entry or a turn is pending. It SHALL be shown again whenever its conditions hold again: after 清空对话 emptied the list, and after a first turn failed with nothing arrived, which leaves no entry (`chat-panel` "A failed chat keeps what arrived").

#### Scenario: Map without history

- **WHEN** a map has no stored turns, AI is available, the user opens the chat panel and the history read has answered
- **THEN** the panel shows `可以这样问：` and three buttons named `总结这张导图的要点`, `这张导图还缺哪些方面？` and `把选中的节点展开成三个子节点`, in that order

#### Scenario: A button fills the input and does not send

- **WHEN** the guide is shown, the message input is empty and the user activates `这张导图还缺哪些方面？`
- **THEN** the message input holds `这张导图还缺哪些方面？` and has keyboard focus, no chat request was sent, and the guide is still shown

#### Scenario: A button replaces what the input held

- **WHEN** the guide is shown, the message input holds `草稿` and the user activates `总结这张导图的要点`
- **THEN** the message input holds exactly `总结这张导图的要点` and has keyboard focus, and no chat request was sent

#### Scenario: The guide goes when a turn starts

- **WHEN** the guide is shown, the user activates `总结这张导图的要点` and presses 发送
- **THEN** the pending turn is listed and the guide is not shown, and after `done` the turn is listed and the guide is still not shown

#### Scenario: Map with history

- **WHEN** a map has two stored turns and the user opens the chat panel
- **THEN** both turns are listed and the guide is not shown

#### Scenario: History read pending

- **WHEN** the user opens the chat panel of a map without history and the history read has not answered yet
- **THEN** the guide is not shown, and it is shown once the read answers with an empty page

#### Scenario: History read failed

- **WHEN** the history read fails with a network error
- **THEN** the panel shows `对话记录加载失败，请关闭面板后重新打开` and the guide is not shown

#### Scenario: AI not configured

- **WHEN** the AI status answered `{ "available": false }` and the user opens the chat panel of a map without history
- **THEN** the panel shows `AI 未配置`, and neither `可以这样问：` nor any of the three buttons is shown

#### Scenario: After 清空对话

- **WHEN** the panel lists two turns, AI is available, and the user presses 清空对话 and confirms with 清空
- **THEN** the list is empty and the guide is shown

#### Scenario: First turn fails with nothing arrived

- **WHEN** the guide is shown and the user sends `mock:refused`
- **THEN** no pending turn is listed, the input holds `mock:refused`, and the guide is shown again

#### Scenario: Buttons are disabled during another AI session

- **WHEN** a Grow session runs and the user opens the chat panel of a map without history
- **THEN** the three buttons are disabled, and they are enabled once the session ends

### Requirement: Guides are static and cannot be dismissed

The three guides of this capability SHALL be shown by their conditions alone:

- No guide SHALL have a control that dismisses or hides it. The only controls in the guides are 新建导图 in the library, the link 去模型设置 on the empty canvas, and the three buttons in the chat panel.
- The app SHALL store nothing about a guide having been seen: not in browser storage, not in a cookie and not on the server. A guide SHALL be shown every time its condition holds, including after a reload.
- The app SHALL have no first-use tour: no sequence of steps, overlay or highlight walks a user through the controls.

#### Scenario: Guides return after a reload

- **WHEN** the library guide, the empty-canvas guide and the chat panel guide have each been shown, and the user reloads the page and, for the chat guide, opens the panel again
- **THEN** each guide is shown again

#### Scenario: No dismiss control

- **WHEN** each of the three guides is shown, with AI available and, for the empty-canvas guide, also in the AI-unavailable state
- **THEN** the library guide holds no control but 新建导图, the empty-canvas guide holds no control but the link 去模型设置 in the AI-unavailable state and none otherwise, and the chat panel guide holds no control but its three buttons

#### Scenario: Showing a guide stores nothing

- **WHEN** the keys of the browser's local storage and session storage and the names of its cookies are recorded, and the user then sees the library guide, reloads the page and sees it again, and does the same for the empty-canvas guide and the chat panel guide of an open map
- **THEN** showing a guide added no key and no cookie: the keys and the cookie names before and after each guide was shown are the same

#### Scenario: No tour for a new account

- **WHEN** a newly registered user opens the library, creates a map and opens its chat panel for the first time
- **THEN** no dialog, overlay or highlight is shown beyond the pages' own content and the three guides
