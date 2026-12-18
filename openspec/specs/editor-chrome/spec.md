# editor-chrome Specification

## Purpose

Define the editor header: what it holds and in which order, how a long map title is shown, where the AI status sits, and the undo-and-retry offer after a generation that failed part-way.

## Requirements

### Requirement: The header holds its controls in a fixed order

At a viewport width of 640 px or more, the editor header SHALL hold, in this order:

1. the 返回导图列表 link (`map-library`);
2. the map title;
3. the save status (`map-persistence`);
4. the AI status ("The AI status has a reserved place");
5. the place where other capabilities put their header controls;
6. the 对话 button (`chat-panel`);
7. the session menu.

Below 640 px the header is defined by `responsive-viewing`.

#### Scenario: Header order at desktop width

- **WHEN** a map is open at a viewport 1280 px wide
- **THEN** the header shows, in order, the 返回导图列表 link, the map title, the save status, the AI status place, the 对话 button and the session menu

### Requirement: A long map title stays on one line

The header SHALL show the map title on one line. A title longer than the room the header has for it SHALL be cut with an ellipsis and SHALL NOT wrap. The title's accessible name SHALL be the full title.

#### Scenario: Long title is truncated

- **WHEN** the open map's title is longer than the room the header has for it
- **THEN** the title is shown on one line ending in an ellipsis, and the header is as tall as it is with a short title

#### Scenario: Accessible name is the full title

- **WHEN** the open map's title is truncated in the header
- **THEN** the title's accessible name is the whole title, not the truncated text

### Requirement: The AI status has a reserved place

At a viewport width of 640 px or more, while an AI session of any kind (Generate, Grow, Import or Chat) runs, the AI status place SHALL show the text `AI 正在生成…` and the 停止生成 control, which is the Stop control of `topic-generation`, `node-grow`, `text-import` and `chat-panel`; what the control does is defined there. While no session runs, the place SHALL be empty.

The width of the place SHALL be reserved whether or not a session runs: no other header item SHALL change position or size when a session starts or ends.

Below 640 px the header is defined by `responsive-viewing`.

#### Scenario: Status during a generation

- **WHEN** a map is open at a viewport 1280 px wide and a generation runs
- **THEN** the header shows `AI 正在生成…` and a button named 停止生成, and both are gone once the generation ends

#### Scenario: Status for every session kind

- **WHEN** a map is open at a viewport 1280 px wide and a Grow session, an Import session and a Chat session each run
- **THEN** the header shows `AI 正在生成…` and 停止生成 during each of them

#### Scenario: Nothing moves when a session starts or ends

- **WHEN** a map is open at a viewport 1280 px wide and an AI session starts and then ends
- **THEN** the 返回导图列表 link, the map title, the save status, the 对话 button and the session menu have the same position and size before, during and after the session

### Requirement: A generation that failed part-way offers 撤销并重试

A `生成中断：` notice is the one `topic-generation` raises when a Generate session fails after its first op and keeps the partial result as one undo step. That notice SHALL carry a 撤销并重试 action. Activating it SHALL:

- undo that generation's undo step, so the tree is in its pre-generation state and the topic form is shown again (`topic-generation` "Topic input appears only on an empty map");
- restore the map title the generation replaced, when it replaced one (`topic-generation` "Nothing changes before the first op");
- fill the topic input with the topic that failed;
- dismiss the notice;
- send no request. The user submits the form to try again.

The action SHALL be on the notice only while that generation's undo step is the newest step of the undo history and has not been undone. It SHALL leave the notice as soon as:

- another undo step is added;
- that step is undone by any other means, Cmd/Ctrl+Z or the 撤销 control;
- an AI session starts.

Once it has left, the action SHALL NOT return, also when the step is redone. The notice itself stays as `notices` defines.

After 撤销并重试 the undone generation is an ordinary redo entry. Redoing it SHALL restore the generated tree and SHALL leave the map title as it is, because the title is map metadata outside the undo history (`topic-generation` "Nothing changes before the first op").

No other notice SHALL carry the action:

- a `生成失败：` notice, whether the generation failed before its first op or was rolled back after a rejected op, leaves nothing to undo;
- Grow, Import and Chat failures keep their target on the canvas.

#### Scenario: Offered after a mid-stream failure

- **WHEN** the user generates `学习 TypeScript` and the server ends the stream with `provider-error` after two ops
- **THEN** the notice `生成中断：AI 服务出错，请稍后重试` carries the action 撤销并重试

#### Scenario: Undo and return to the topic form

- **WHEN** the user generates `学习 TypeScript` on a map titled `新导图`, the stream ends with `provider-error` after two ops, and the user activates 撤销并重试
- **THEN** the map has only the primary root with its pre-generation text and its title is `新导图` again
- **AND** the topic form is shown with `学习 TypeScript` in the topic input, no notice is shown, and no Generate request is sent

#### Scenario: A title the generation did not replace stays

- **WHEN** the map was renamed to `我的计划` before a generation that failed after two ops, and the user activates 撤销并重试
- **THEN** the title is still `我的计划` and the topic form is shown with the failed topic

#### Scenario: Another undo step removes the action

- **WHEN** the notice `生成中断：AI 服务出错，请稍后重试` is shown with 撤销并重试 and the user adds a child node
- **THEN** the notice no longer carries 撤销并重试

#### Scenario: A manual undo removes the action

- **WHEN** the notice `生成中断：AI 服务出错，请稍后重试` is shown with 撤销并重试 and the user presses Cmd/Ctrl+Z
- **THEN** the generation's step is undone, the notice is still shown, and it no longer carries 撤销并重试

#### Scenario: Redo after a manual undo does not bring the action back

- **WHEN** the user has undone the failed generation with Cmd/Ctrl+Z and then presses Cmd/Ctrl+Shift+Z
- **THEN** the generated tree is shown again and no notice carries 撤销并重试

#### Scenario: Redo after 撤销并重试

- **WHEN** the user generated `学习 TypeScript` on a map titled `新导图`, the stream ended with `provider-error` after two ops, the user activated 撤销并重试 and then presses Cmd/Ctrl+Shift+Z
- **THEN** the generated tree is shown again, the map title is still `新导图`, and no notice carries 撤销并重试

#### Scenario: A new AI session removes the action

- **WHEN** the notice `生成中断：AI 服务出错，请稍后重试` is shown with 撤销并重试 and the user starts a Grow session on a node
- **THEN** no notice carries 撤销并重试 from the moment the session starts

#### Scenario: Failure before the first op

- **WHEN** the server answers `invalid-output` before any op
- **THEN** the notice `生成失败：AI 返回的内容无法使用，请重试` carries no 撤销并重试 action

#### Scenario: Rolled-back generation

- **WHEN** a streamed Generate op targets a node that does not exist in the map, after an earlier op was applied
- **THEN** the notice `生成失败：AI 返回的内容无法使用，请重试` carries no 撤销并重试 action

#### Scenario: Grow, Import and Chat failures

- **WHEN** a Grow session, an Import session and a Chat session with the chat panel closed each end with `provider-error` after one op
- **THEN** none of the failure notices `生长中断：AI 服务出错，请稍后重试`, `导入中断：AI 服务出错，请稍后重试` and `对话中断：AI 服务出错，请稍后重试` carries a 撤销并重试 action
