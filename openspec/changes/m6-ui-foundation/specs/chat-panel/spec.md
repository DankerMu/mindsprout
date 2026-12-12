## MODIFIED Requirements

### Requirement: The 对话 button opens a docked chat panel

The editor header SHALL have a 对话 toggle button. Pressing it SHALL open the chat panel, and pressing it again SHALL close it. The panel SHALL be closed whenever the editor opens a map, including after a reload; its open state SHALL NOT be persisted.

The panel SHALL have a header that shows the title 对话 and a close button whose accessible name is 关闭对话. Pressing the close button SHALL close the panel as pressing 对话 does while the panel is open, and SHALL move keyboard focus to the canvas. Nothing else changes, so a running chat session continues ("Closing the panel leaves the chat session running").

- **640 px and above.** The panel SHALL be docked to the right of the canvas. While it is open the canvas SHALL narrow to make room for it, and the note card SHALL keep its position inside the canvas.
- **Below 640 px.** The panel SHALL be a full-width drawer, and the canvas SHALL keep its width. `responsive-viewing` "Chat and note are modal full-width drawers, one at a time" defines the drawer and is binding here:
  - it is modal over the canvas area only, so the header row with its Stop control and the editor notice stay operable while it is open;
  - opening it SHALL close the note drawer;
  - it closes by 关闭对话, by Escape pressed inside it, by a press on the canvas area outside it, when the note drawer is opened, and when 对话 is chosen again; after the first three, keyboard focus is on the canvas.

  The 对话 control is offered where `responsive-viewing` puts it.

#### Scenario: Closed by default

- **WHEN** the user opens a map in the editor
- **THEN** the chat panel is not shown and the 对话 button is not pressed

#### Scenario: Toggle the panel

- **WHEN** the viewport is 1280 px wide and the user presses 对话, then presses it again
- **THEN** the panel appears to the right of the canvas and the canvas is narrower, then the panel disappears and the canvas has its full width

#### Scenario: Note card beside the panel

- **WHEN** the viewport is 1280 px wide, one node is selected and the user opens the panel
- **THEN** the note card stays inside the canvas area and neither covers nor is covered by the panel

#### Scenario: Reload closes the panel

- **WHEN** the user opens the panel and reloads the page
- **THEN** the panel is closed

#### Scenario: Panel header

- **WHEN** the user opens the panel
- **THEN** the panel's header shows the title 对话 and a close button named 关闭对话

#### Scenario: Close button closes the panel

- **WHEN** the panel is open and the user presses its close button
- **THEN** the panel is not shown, the 对话 button is not pressed, the canvas has keyboard focus, and pressing 对话 opens the panel again

#### Scenario: Close button during a chat session

- **WHEN** a chat session runs and the user presses the panel's close button
- **THEN** the panel closes, the session keeps running, and the header Stop control stays visible until the session ends

#### Scenario: Drawer below 640 px

- **WHEN** the viewport is 390 px wide and the user opens the panel
- **THEN** the panel is a drawer that spans the viewport's width over the canvas area, the header row stays visible, the canvas keeps its width, and the panel's close button closes it and leaves keyboard focus on the canvas

#### Scenario: Escape and a press outside close the drawer

- **WHEN** the viewport is 390 px wide, the chat drawer is open, and the user presses Escape with focus inside it or, another time, presses the canvas area outside it
- **THEN** the drawer is closed each time, the 对话 control is not pressed, and the canvas has keyboard focus

#### Scenario: Opening the drawer closes the note drawer

- **WHEN** the viewport is 390 px wide, the note drawer is open and the user chooses 对话 in the header's overflow menu
- **THEN** the chat drawer is shown and the note drawer is closed

#### Scenario: Header Stop with the drawer open

- **WHEN** the viewport is 390 px wide, the chat drawer is open and a chat session runs
- **THEN** the header row shows its Stop control beside the open drawer, and activating it stops the session as "Stop and leaving keep the applied edits" defines

### Requirement: Chat notices use fixed texts

Chat failures SHALL show a notice built from this table:

| code                | text                                 |
| ------------------- | ------------------------------------ |
| `timeout`           | `生成超时，请重试`                   |
| `provider-error`    | `AI 服务出错，请稍后重试`            |
| `invalid-output`    | `AI 返回的内容无法使用，请重试`      |
| `refused`           | `AI 拒绝了这个请求，请换个说法`      |
| `context-too-large` | `导图太大，超出模型的上下文长度`     |
| `summary-failed`    | `对话记录总结失败，请重试或清空对话` |
| `network`           | `网络连接失败，请检查网络后重试`     |
| `too-large`         | `导图太大，无法发送给 AI`            |
| `not-found`         | `导图不存在或已被删除`               |

The prefix SHALL be `对话失败：` when neither text nor op had arrived, and `对话中断：` otherwise. When the failing provider is the user's own configuration (stream error `source: "user"`), the notice SHALL end with the suffix `（使用的是你在设置页配置的模型，请检查设置）`.

The following server answers have their own handling. In each of them the map SHALL be unchanged, no undo entry SHALL be added and the input SHALL hold the message again:

- `ai-unavailable`: the notice SHALL read `对话失败：AI 未配置`, and it is shown only when the answer arrives while the panel is closed ("The panel shows when AI is unavailable").
- `provider-settings-unavailable`: the notice SHALL read `对话失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置`.
- `unauthenticated`: the editor SHALL show the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` without navigating.

**Where the notice shows.** A chat failure notice is every message with the prefix `对话失败：` or `对话中断：`, whether this requirement or "A rejected chat op rolls the turn back" defines it. Its place is fixed at the moment the failure happens and does not change afterwards:

- When the failure happens while the chat panel is open, the notice SHALL show inside the panel, above the message input, and SHALL NOT be raised as an editor notice.
- When the failure happens while the panel is closed, the notice SHALL be raised as an editor notice (`notices`).
- The text SHALL be the same in both places.

**The notice inside the panel.** It SHALL hold its own control named 关闭提示. It SHALL stay until the user dismisses it, a newer chat failure replaces it, or the next sent message clears it. Closing and reopening the panel SHALL keep it.

**Two exceptions.**

- The session-expiry notice is not a chat failure notice: it SHALL be an editor notice whether the panel is open or closed.
- `ai-unavailable` answered while the panel is open SHALL show only the panel's unavailable state ("The panel shows when AI is unavailable"): no chat failure notice appears, in the panel or as an editor notice.

#### Scenario: Context too large

- **WHEN** a chat stream ends with `error` `context-too-large` before any text or op
- **THEN** the notice reads `对话失败：导图太大，超出模型的上下文长度`, the map is unchanged and the input holds the message

#### Scenario: Summary failed

- **WHEN** a chat stream ends with `error` `summary-failed`
- **THEN** the notice reads `对话失败：对话记录总结失败，请重试或清空对话` and the map is unchanged

#### Scenario: Chat user provider error

- **WHEN** a chat stream ends with `error` `provider-error` and `source: "user"` before any text or op
- **THEN** the notice reads `对话失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）`

#### Scenario: Map deleted elsewhere

- **WHEN** the chat request answers 404 `not-found`
- **THEN** the notice reads `对话失败：导图不存在或已被删除` and the map in the editor is unchanged

#### Scenario: Failure with the panel open shows in the panel

- **WHEN** the panel is open and the user sends `mock:refused`
- **THEN** `对话失败：AI 拒绝了这个请求，请换个说法` is shown inside the panel above the message input, and no editor notice is shown

#### Scenario: Rejected op with the panel open shows in the panel

- **WHEN** the panel is open and a streamed chat op targets a node that does not exist in the map
- **THEN** `对话失败：AI 返回的内容无法使用，请重试` is shown inside the panel above the message input, and no editor notice is shown

#### Scenario: Failure with the panel closed is an editor notice

- **WHEN** the user sends `mock:error-after-1`, closes the panel at once, and the stream ends with `provider-error` after one op
- **THEN** `对话中断：AI 服务出错，请稍后重试` is shown as an editor notice
- **AND** opening the panel afterwards shows no chat failure notice inside it, and the editor notice stays

#### Scenario: Dismiss the notice inside the panel

- **WHEN** `对话失败：AI 拒绝了这个请求，请换个说法` is shown inside the panel and the user activates its 关闭提示
- **THEN** the panel shows no chat failure notice

#### Scenario: The next sent message clears it

- **WHEN** `对话失败：AI 拒绝了这个请求，请换个说法` is shown inside the panel and the user sends `你好`
- **THEN** the panel shows no chat failure notice from the moment the message is sent

#### Scenario: A newer chat failure replaces it

- **WHEN** `对话失败：AI 拒绝了这个请求，请换个说法` is shown inside the panel and the user sends a message whose request answers 413 `too-large`
- **THEN** the panel shows only `对话失败：导图太大，无法发送给 AI`

#### Scenario: Closing and reopening the panel keeps it

- **WHEN** `对话失败：AI 拒绝了这个请求，请换个说法` is shown inside the panel and the user closes the panel and opens it again
- **THEN** the same notice is shown inside the panel, and no editor notice was raised

#### Scenario: Session expiry with the panel open

- **WHEN** the panel is open and the chat request answers 401 `unauthenticated`
- **THEN** `登录已过期，请在新标签页重新登录后继续编辑` is shown as an editor notice, and the panel shows no chat failure notice

#### Scenario: AI unavailable with the panel open

- **WHEN** the panel is open and the chat request answers 503 `ai-unavailable`
- **THEN** the panel shows `AI 未配置`, and `对话失败：AI 未配置` is shown neither inside the panel nor as an editor notice

#### Scenario: AI unavailable with the panel closed

- **WHEN** the user sends a message, closes the panel at once, and the chat request then answers 503 `ai-unavailable`
- **THEN** `对话失败：AI 未配置` is shown as an editor notice

### Requirement: 清空对话 clears the map's history after confirmation

The panel SHALL have a 清空对话 button. Pressing it SHALL open the shared confirmation dialog (`ui-foundation` "The shared confirmation dialog behaves the same everywhere") before anything is sent. The dialog SHALL ask `确定清空这张导图的全部对话记录吗？` and offer the buttons 清空 and 取消. Confirming with 清空 SHALL send one clear request for the map's history (`chat-history`), with the Session binding and `Content-Type: application/json` as map delete requests carry them, and, on success, empty the panel's list. Cancelling, by 取消 or by Escape, SHALL close the dialog, send nothing, change nothing and return keyboard focus to 清空对话. Clearing SHALL change neither the map nor the undo history. When clearing fails, the panel SHALL show `清空失败，请稍后重试` and keep its list; a 401 SHALL show the session-expiry notice instead.

#### Scenario: Clear after confirmation

- **WHEN** the panel lists two turns and the user presses 清空对话 and confirms with 清空
- **THEN** one clear request is sent, the list is empty, and reloading and reopening the panel lists nothing

#### Scenario: Cancel clearing

- **WHEN** the user presses 清空对话 and chooses 取消
- **THEN** no clear request is sent, the list is unchanged, and keyboard focus is on 清空对话

#### Scenario: Clearing fails

- **WHEN** the clear request fails with a network error
- **THEN** the panel shows `清空失败，请稍后重试` and still lists every turn

#### Scenario: Clear leaves the map alone

- **WHEN** a chat turn added a node and the user then clears the history
- **THEN** the node remains and one undo still removes it

#### Scenario: The confirmation is the shared dialog

- **WHEN** the panel lists two turns and the user presses 清空对话
- **THEN** the shared confirmation dialog opens with `确定清空这张导图的全部对话记录吗？` and the buttons 清空 and 取消, the editor outside it is not operable, and no clear request has been sent

#### Scenario: Escape cancels clearing

- **WHEN** the confirmation is open and the user presses Escape
- **THEN** the dialog closes, no clear request is sent, the list is unchanged, and keyboard focus is on 清空对话

### Requirement: The panel shows when AI is unavailable

After any AI request in this editor visit answered `ai-unavailable`, the panel SHALL show `AI 未配置` and 发送 SHALL stay disabled for the rest of the visit. A chat request that answers `ai-unavailable` SHALL have the same effect on the other AI entries as any AI request does. When that answer arrives while the panel is open, the panel's `AI 未配置` SHALL be all that is shown for it; the notice `对话失败：AI 未配置` is raised only while the panel is closed ("Chat notices use fixed texts").

#### Scenario: Chat with AI unavailable

- **WHEN** the user sends a message and the server answers 503 `ai-unavailable` while the panel is open
- **THEN** the panel shows `AI 未配置`, no notice reading `对话失败：AI 未配置` is shown, 发送 is disabled, and the `AI 生长` submenu is disabled afterwards

#### Scenario: Unavailable from another AI entry

- **WHEN** a Grow request in this visit answered `ai-unavailable` and the user opens the panel
- **THEN** the panel shows `AI 未配置` and 发送 is disabled
