# chat-panel Specification

## Purpose

Let a user talk with AI about the open map in a panel docked beside the canvas, or a full-width drawer below 640 px, where each message is one undoable AI session that may edit the map and streams a reply rendered as safe Markdown, next to the map's stored conversation.

## Requirements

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

### Requirement: The stored history loads when the panel first opens for a map

The first time the panel opens for a map in an editor visit, the editor SHALL read the newest page of that map's history (`chat-history` "History read route", without `before`) with the Session binding, as map requests do (`account-auth`). Older pages SHALL be read only by 加载更早 ("加载更早 loads the next older page").

Once the newest page has been read, closing and reopening the panel for the same map SHALL send no history read and SHALL keep every entry already loaded: the newest page, every older page loaded by 加载更早, and the turns settled in this visit. After reopening, 加载更早 SHALL be shown exactly when the oldest loaded page has an older page, as before the panel was closed.

When another map loads, the editor SHALL forget the loaded history. When the read fails, the panel SHALL show `对话记录加载失败，请关闭面板后重新打开`, sending SHALL stay available, and the next opening SHALL read the newest page again. When the read answers 401, the editor SHALL show the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` without navigating.

#### Scenario: First open loads the history

- **WHEN** a map has two stored turns and the user opens the panel
- **THEN** exactly one history read is sent, without `before`, and both turns are listed

#### Scenario: Reopen does not reload

- **WHEN** the user opens the panel, closes it and opens it again on the same map
- **THEN** exactly one history read has been sent

#### Scenario: Another map forgets the history

- **WHEN** the user opens the panel on map A, goes to map B and opens the panel there
- **THEN** a history read for B is sent, and none of A's entries is listed

#### Scenario: History load fails

- **WHEN** the history read fails with a network error
- **THEN** the panel shows `对话记录加载失败，请关闭面板后重新打开`, 发送 stays usable, and closing and reopening the panel sends a new history read

#### Scenario: First open loads only the newest page

- **WHEN** a map has 120 stored turns and the user opens the panel
- **THEN** exactly one history read is sent, without `before`, and the panel lists turns 71 to 120 with 加载更早 above turn 71

#### Scenario: Reopening keeps the older pages loaded

- **WHEN** a map has 120 stored turns, the user opens the panel, loads one older page so that turns 21 to 120 are listed, closes the panel and opens it again
- **THEN** the panel lists turns 21 to 120 with 加载更早 above turn 21, and the reopening sent no history read

#### Scenario: Reopening keeps the turns settled in this visit

- **WHEN** the panel lists turns 21 to 120 after one older page was loaded, a chat turn sent in this visit ends with `done`, and the user closes the panel and opens it again
- **THEN** the panel lists turns 21 to 120 and then the turn settled in this visit, and the reopening sent no history read

#### Scenario: Reopening after every page was loaded

- **WHEN** a map has 120 stored turns, the user opens the panel, loads both older pages so that turns 1 to 120 are listed, closes the panel and opens it again
- **THEN** the panel lists turns 1 to 120 and shows no 加载更早

### Requirement: The panel lists turns and summary dividers

The panel SHALL list the loaded history oldest first, then the pending turn of a running session:

- each turn SHALL show the user's message as plain text and the reply rendered as Markdown ("Replies render as Markdown that cannot load or navigate");
- a turn with status `stopped` SHALL show `已停止`, and one with status `failed` SHALL show `已中断`;
- a summary entry SHALL show as the divider `以上对话已总结`, with no summary text.

A turn that ended with `done`, and every turn read from the history, SHALL show one line of change counts under its reply: `改动：新增 <added>，修改 <updated>，删除 <deleted>，移动 <moved>`, or `未改动导图` when all four counts are 0. A turn that ended in this visit without `done` SHALL show no count line. A summary divider SHALL appear from the next read of the newest page; a summary stored during this visit SHALL NOT add a divider before then, and reading an older page SHALL NOT add one.

#### Scenario: Divider for a summary

- **WHEN** the loaded history is two turns, a summary and one turn
- **THEN** the panel lists the two turns, the divider `以上对话已总结` and the last turn, in that order

#### Scenario: Status labels

- **WHEN** the loaded history has one `completed`, one `stopped` and one `failed` turn
- **THEN** only the second shows `已停止` and only the third shows `已中断`

#### Scenario: Change-count line

- **WHEN** a turn's counts are `{ "added": 2, "updated": 1, "deleted": 0, "moved": 1 }`
- **THEN** its line reads `改动：新增 2，修改 1，删除 0，移动 1`

#### Scenario: Zero-change line

- **WHEN** a turn's counts are all 0
- **THEN** its line reads `未改动导图`

#### Scenario: User message is not Markdown

- **WHEN** the user's message is `**粗体**`
- **THEN** the entry shows the literal text `**粗体**`

#### Scenario: An older page adds no divider for a new summary

- **WHEN** the panel lists turns 71 to 120 of 120 stored turns, a chat turn sent in this visit stores a summary and ends with `done`, and the user then loads one older page
- **THEN** the panel lists turns 21 to 120 and then the new turn, with no divider between turn 120 and the new turn
- **AND** after a reload, opening the panel lists the divider `以上对话已总结` between turn 120 and that turn

### Requirement: The list follows the newest turn

The `对话记录` list SHALL scroll on its own, independently of the page. The list is at its end when its unscrolled remainder below the visible part is at most 4 px.

- The list SHALL scroll to its end, wherever the user had scrolled, when the panel opens, when a read of the newest page completes, and when the user sends a message.
- When an older page is listed above the entries ("加载更早 loads the next older page"), every entry that was listed before SHALL stay at the place on screen it had before the page was listed. The list SHALL scroll neither to its end nor to the start of the older page.
- Every other change to the list SHALL keep the list at its end if it was at its end before the change, and SHALL NOT move it otherwise. These changes are a growing pending reply and a turn listed when its session ends.

Streaming updates SHALL still re-render only the pending turn.

#### Scenario: Opening shows the newest turn

- **WHEN** the stored history is taller than the list and the user opens the panel
- **THEN** after the history read the list is at its end

#### Scenario: Sending shows the pending turn

- **WHEN** the user has scrolled the list to its first turn and sends a message
- **THEN** the list is at its end and the pending turn with the message is in view

#### Scenario: A growing reply stays in view

- **WHEN** the list is at its end and the pending reply grows taller than the list
- **THEN** the list stays at its end, also after `done` lists the turn with its change-count line

#### Scenario: Reading earlier turns is not interrupted

- **WHEN** the user scrolls the list more than 4 px away from its end while the reply streams, and the turn then ends with `done`
- **THEN** the list keeps the user's scroll position, also after the turn is listed

#### Scenario: Reopening during the session shows the pending turn

- **WHEN** the user closes the panel during a session with a history taller than the list and opens it again
- **THEN** the list is at its end with the pending turn and the reply received so far in view

#### Scenario: An older page keeps the reading position

- **WHEN** the panel lists turns 71 to 120, taller than the list, the user scrolls up until turn 71 is in view and activates 加载更早, and the older page is listed
- **THEN** turn 71 is at the same distance from the top of the list's visible part as before the page was listed, the list is not at its end, and scrolling up brings turn 70 and then the older turns into view

### Requirement: Sending a message starts a chat session

The panel SHALL have a multi-line message input and a 发送 button, disabled while the message is blank after trimming. Pressing 发送 SHALL send one chat request (`ai-chat-api`) carrying the map id, the message, the map title, every node of the forest with its id, text, note and colour, and the ids of the nodes selected at that moment. It SHALL never send collapsed flags or positions. Selection changes during the session SHALL NOT change the request.

On sending, the input SHALL be emptied and the pending turn SHALL show the message. Each `text` delta SHALL be appended to the pending reply as it arrives, and each `op` SHALL be applied through the map reducer as it arrives. On `done`, the pending turn SHALL become a listed turn with the received change counts.

#### Scenario: Blank message cannot be sent

- **WHEN** the message input holds only spaces and line breaks
- **THEN** 发送 is disabled and no request is sent

#### Scenario: Request carries notes, colours and selection

- **WHEN** two nodes are selected, one node has a note and one has the colour `blue`, and the user sends a message
- **THEN** the request carries the note text, the colour, and exactly the two selected ids, and no node carries a collapsed flag or a position

#### Scenario: Selection taken at send time

- **WHEN** node A is selected, the user sends a message, and then selects node B while the session runs
- **THEN** the request's selected ids are A's alone, and the mock's new child appears under A

#### Scenario: Reply streams in

- **WHEN** the user sends `你好` with the mock provider
- **THEN** the input is empty, the pending turn shows `你好`, its reply grows as text arrives, the new child appears in the map, and after `done` the turn shows `改动：新增 1，修改 0，删除 0，移动 0`

### Requirement: Chat shares the AI session lock

At most one AI session, Generate, Grow, Import or Chat, SHALL run at a time. While a chat session runs, the editor SHALL refuse every tree change other than the session's own ops: creating, deleting, moving, recolouring, editing text or notes, undo and redo. Menus, drag, toolbar controls and the shortcuts that edit the tree SHALL do nothing and raise no error. Ctrl/Cmd+/ is not a tree-editing shortcut: it opens and closes the chat panel during a session (`editor-shortcuts` "Ctrl/Cmd+/ opens and closes the chat panel"). Panning, zooming and selection SHALL remain available. A Stop control SHALL be visible for the whole session ("Closing the panel leaves the chat session running"). While any AI session runs, the message input, 发送 and 清空对话 SHALL be disabled.

#### Scenario: Edit refused during chat

- **WHEN** the user presses Tab, Delete or Cmd/Ctrl+Z while a chat session runs
- **THEN** the tree changes only by streamed ops and no console error is logged

#### Scenario: Grow refused during chat

- **WHEN** a chat session runs and the user attempts Grow on any node
- **THEN** no Grow request is sent

#### Scenario: Chat disabled during Grow

- **WHEN** a Grow session runs and the user opens the panel
- **THEN** the message input, 发送 and 清空对话 are disabled and no chat request can be sent

### Requirement: A chat turn is one undo step

Everything one chat session changes SHALL form one undo step, labelled `chat`. One undo SHALL restore the exact pre-session map, including deleted subtrees, moved nodes, notes and colours; redo SHALL reapply the session. This SHALL hold for completed sessions and for sessions stopped or interrupted after their first op. A session that applied no op SHALL add no undo step. Undo and redo SHALL NOT change the panel's list or the stored history.

#### Scenario: Undo a chat turn

- **WHEN** a `mock:edit-all` turn completes and the user presses Cmd/Ctrl+Z once
- **THEN** the map equals its state before the message, and the turn is still listed in the panel

#### Scenario: Text-only reply leaves no undo step

- **WHEN** a `mock:text-only` turn completes
- **THEN** the map is unchanged, undo has nothing new to undo, and the turn shows `未改动导图`

### Requirement: Stop and leaving keep the applied edits

During a chat session the panel SHALL show a 停止 button, and the editor header SHALL show its Stop control, which stops the turn in the same way ("Closing the panel leaves the chat session running"). 停止 SHALL abort the request, keep every op already applied as one undo step, keep the partial reply in the list marked `已停止`, show no notice and unlock editing. When nothing had arrived, neither text nor op, the pending turn SHALL be removed from the list and the input SHALL hold the message again. Leaving the editor while a chat session runs, by unmount or pagehide, SHALL abort the request, close the session like 停止, and save through the normal save path.

#### Scenario: Stop after an edit

- **WHEN** the user presses 停止 after the first op and some text arrived
- **THEN** the applied change remains, one undo reverts it, the partial reply is listed with `已停止`, no notice is shown and editing is unlocked

#### Scenario: Stop before anything arrived

- **WHEN** the user presses 停止 before any text or op arrived
- **THEN** the map and undo history are unchanged, no pending turn is listed, and the input holds the sent message

#### Scenario: Leaving during chat

- **WHEN** the user navigates to the library after the first chat op was applied and while the session runs
- **THEN** the request is aborted, and the map reopened later contains the change applied before leaving

### Requirement: Closing the panel leaves the chat session running

Closing the panel with the 对话 button while a chat session runs SHALL neither stop nor fail the session. The request SHALL continue, each `op` SHALL still be applied through the map reducer, and each `text` delta SHALL still be added to the pending reply. The session lock SHALL stay in force.

The editor header's Stop control, the one shown during Generate, Grow and Import sessions (`topic-generation`), SHALL be visible for the whole chat session, whether the panel is open or closed. Both controls SHALL stop the turn as defined in "Stop and leaving keep the applied edits". Keyboard focus depends on which control stopped the turn.

Reopening the panel during the session SHALL show the pending turn with the message and the reply text received so far, and SHALL NOT read the history again. A session that ends while the panel is closed SHALL end as it does with the panel open:

- on `done`, the turn SHALL be listed with its change counts when the panel is next opened;
- on a failure, the editor SHALL show the notice from "Chat notices use fixed texts" at once, without the panel being open, and the next opening SHALL show what "A failed chat keeps what arrived" defines: the partial reply marked `已中断`, or the message back in the input when nothing had arrived.

#### Scenario: Panel closed mid-session

- **WHEN** the user sends a message, closes the panel after the first text arrived, and the stream then sends one op and `done`
- **THEN** the op's change appears in the map, editing stays locked until `done`, and the header Stop control is visible until `done`

#### Scenario: Stop with the panel closed

- **WHEN** the user closes the panel during a chat session that has applied one op, and presses the header Stop control
- **THEN** the request is aborted, the applied change remains as one undo step, editing is unlocked, no notice is shown, and reopening the panel lists the partial reply with `已停止`

#### Scenario: Reopen during the session

- **WHEN** the user closes the panel during a chat session and opens it again before the session ends
- **THEN** the pending turn shows the message and the reply text received so far, 停止 is shown, and no second history read is sent

#### Scenario: Turn completes while the panel is closed

- **WHEN** a chat session ends with `done` while the panel is closed, and the user opens the panel
- **THEN** the turn is listed with its reply and its change-count line

#### Scenario: Failure while the panel is closed

- **WHEN** the user sends `mock:error-after-1`, closes the panel at once, and the stream ends with `provider-error` after one op
- **THEN** the notice `对话中断：AI 服务出错，请稍后重试` is shown while the panel is closed, and reopening the panel lists the turn with `已中断`

### Requirement: A turn that ends in the open panel hands focus to the message input

When the panel is open and keyboard focus is inside it or on no element, focus SHALL move to the message input when the turn ends with `done`, the panel's 停止, a failure, a rejected op's rollback or a stream that ends without `changes`.

The header Stop control has its own focus rule. When it stops a chat turn with no drawer open, focus SHALL move to the canvas whether the chat panel is docked or closed. If a drawer is open, it SHALL stay open and focus SHALL move inside it. The canvas SHALL remain out of reach until the drawer closes (`responsive-viewing` "Chat and note are modal full-width drawers, one at a time").

For other AI session endings, including a chat turn that finishes with the panel closed, focus on no element SHALL move to the canvas when no drawer is open. Focus the user placed on another element SHALL NOT be moved.

#### Scenario: Turn completes with the panel open

- **WHEN** one node is selected, the user presses 发送, and the turn adds one child and ends with `done`
- **THEN** the message input has focus; pressing Backspace, Enter and Cmd/Ctrl+Enter there, then Tab, changes no node and sends no request; and afterwards one undo restores the map from before the turn and leaves nothing to undo

#### Scenario: Panel 停止 returns focus to the input

- **WHEN** the user presses the panel's 停止 after the first op
- **THEN** the message input has focus

#### Scenario: Failure returns focus to the input

- **WHEN** a `mock:error-after-1` turn ends with `provider-error` while the panel is open
- **THEN** the notice is shown and the message input has focus

#### Scenario: Header Stop with a docked or closed panel

- **WHEN** the user presses the header Stop control after one chat op with the panel docked, and in a separate turn with the panel closed and no drawer open
- **THEN** each time the canvas has focus and one Cmd/Ctrl+Z reverts the turn

#### Scenario: Header Stop keeps focus inside the open chat drawer

- **WHEN** the user presses the header Stop control after one chat op with the chat drawer open at 390 px
- **THEN** the drawer stays open with focus inside it, the partial reply is marked `已停止` and no further chat request is sent
- **AND** pressing Escape closes the drawer and focuses the canvas, where one Cmd/Ctrl+Z reverts the turn

#### Scenario: Turn ends while the panel is closed

- **WHEN** the user closes the panel during a chat session, focus is on no element, and the turn ends with `done`
- **THEN** the canvas has focus

#### Scenario: Grow with the panel open keeps the canvas rule

- **WHEN** the panel is open, focus is on no element, and a Grow session ends
- **THEN** the canvas has focus, not the message input

#### Scenario: Focus placed elsewhere stays

- **WHEN** the user moves focus to the note card's input during a chat session and the turn ends with `done`
- **THEN** focus stays on the note card's input

### Requirement: Chat edits under a collapsed node expand it

When an `add_children` op arrives whose parent is collapsed, or a `move_node` op whose destination parent is collapsed, the chat session SHALL first expand that parent, inside the turn's undo step, as Import and Grow do for their target (`text-import`, `node-grow`). One undo SHALL restore the collapsed state together with the rest of the turn, and a rolled-back turn ("A rejected chat op rolls the turn back") SHALL restore it too.

Only the node that receives the children SHALL be expanded. A collapsed ancestor above it SHALL stay collapsed, so the added or moved nodes stay hidden until the user expands that ancestor. An `update_node` or `delete_node` op SHALL NOT change any node's collapsed state. The expansion is the editor's own change and never an op of the stream (`ai-chat-api` "Chat ops stay within the chat vocabulary"). It SHALL happen only together with such an op, so a turn without ops still adds no undo step.

#### Scenario: Chat adds under a collapsed node

- **WHEN** a collapsed node with two children is selected and the user sends `你好` with the mock provider
- **THEN** the node is expanded and shows its two old children and the new child, and one undo removes the new child and collapses the node again

#### Scenario: Chat moves a node into a collapsed node

- **WHEN** a chat op moves node A under a collapsed node B
- **THEN** B is expanded and shows A, and one undo returns A to its old place and collapses B again

#### Scenario: Collapsed ancestor stays collapsed

- **WHEN** a chat op adds a child under node N, N is expanded, and N's parent P is collapsed
- **THEN** P stays collapsed, the new child exists in the map and is not shown until the user expands P

#### Scenario: Other ops leave collapse state alone

- **WHEN** a chat turn changes the text of one child of a collapsed node and deletes another, and adds or moves nothing under that node
- **THEN** the node stays collapsed

#### Scenario: Text-only turn expands nothing

- **WHEN** a collapsed node is selected and a `mock:text-only` turn completes
- **THEN** the node stays collapsed and undo has nothing new to undo

### Requirement: A failed chat keeps what arrived

When a chat request fails in any way other than 停止 or a reducer rejection, whether by an error answer before the stream, a network failure, an `error` event or a stream that ends without a terminal event, the editor SHALL show the notice from "Chat notices use fixed texts" and unlock editing. If text or ops had arrived, it SHALL keep every op already applied as one undo step and keep the partial reply in the list marked `已中断`. When nothing had arrived, neither text nor op, the pending turn SHALL be removed from the list, the map and undo history SHALL be unchanged, and the input SHALL hold the message again.

#### Scenario: Failure with nothing arrived

- **WHEN** the user sends `mock:refused`
- **THEN** no pending turn is listed, the input holds `mock:refused`, the map is unchanged and the notice reads `对话失败：AI 拒绝了这个请求，请换个说法`

#### Scenario: Failure after an edit

- **WHEN** the user sends `mock:error-after-1` and the stream ends with `provider-error` after one op
- **THEN** that op's change remains, one undo reverts it, the turn is listed with `已中断`, and the notice reads `对话中断：AI 服务出错，请稍后重试`

#### Scenario: Request fails before the stream

- **WHEN** the user sends a message and the chat request answers 413 `too-large`
- **THEN** no pending turn is listed, the input holds the message, the map is unchanged and the notice reads `对话失败：导图太大，无法发送给 AI`

### Requirement: A rejected chat op rolls the turn back

If the map reducer rejects a streamed chat op, the editor SHALL do all of the following:

- restore the map to its pre-session state with no undo entry;
- abort the request and unlock editing;
- keep the reply text received so far in the list, marked `已停止`, with no count line;
- show `对话失败：AI 返回的内容无法使用，请重试`.

Because the request is aborted, the server stores the turn as `stopped`, with change counts that include the rolled-back ops (`ai-chat-api` "A chat turn is stored when its stream ends"); the next history read shows it that way. The next chat request carries the restored map.

#### Scenario: Chat reducer rejection

- **WHEN** a streamed chat op targets a node that does not exist in the map, after some reply text and an earlier op of the turn were applied
- **THEN** the map returns to its pre-session state, undo has nothing new to undo, the turn is listed with the reply text received so far and `已停止`, and the notice reads `对话失败：AI 返回的内容无法使用，请重试`

#### Scenario: Rolled-back turn after reload

- **WHEN** a turn was rolled back after one applied `add_children` op creating one node, and the user reloads and opens the panel
- **THEN** the turn is listed with `已停止` and the line `改动：新增 1，修改 0，删除 0，移动 0`, and the map does not contain that node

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

### Requirement: The panel shows when AI is unavailable

After any AI request in this editor visit answered `ai-unavailable`, the panel SHALL show `AI 未配置` and 发送 SHALL stay disabled for the rest of the visit. A chat request that answers `ai-unavailable` SHALL have the same effect on the other AI entries as any AI request does. When that answer arrives while the panel is open, the panel's `AI 未配置` SHALL be all that is shown for it; the notice `对话失败：AI 未配置` is raised only while the panel is closed ("Chat notices use fixed texts").

#### Scenario: Chat with AI unavailable

- **WHEN** the user sends a message and the server answers 503 `ai-unavailable` while the panel is open
- **THEN** the panel shows `AI 未配置`, no notice reading `对话失败：AI 未配置` is shown, 发送 is disabled, and the `AI 生长` submenu is disabled afterwards

#### Scenario: Unavailable from another AI entry

- **WHEN** a Grow request in this visit answered `ai-unavailable` and the user opens the panel
- **THEN** the panel shows `AI 未配置` and 发送 is disabled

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

### Requirement: Replies render as Markdown that cannot load or navigate

A reply, pending or listed, SHALL be rendered as Markdown. Raw HTML in a reply SHALL never be interpreted and SHALL create no element. An image SHALL render as its alt text only. A link, including an autolinked URL, SHALL render as its text followed by its URL, both as plain text. No element rendered from a reply SHALL load a remote resource or navigate.

#### Scenario: Formatting renders

- **WHEN** a reply contains `**要点**` and a two-item list
- **THEN** the panel shows `要点` in bold and a list with two items

#### Scenario: Raw HTML is inert

- **WHEN** a reply contains `<img src="https://example.test/x.png" onerror="alert(1)">` and `<script>alert(1)</script>`
- **THEN** the panel contains no `img` or `script` element from the reply, no request to `example.test` is made, and no script runs

#### Scenario: Image as alt text

- **WHEN** a reply contains `![示意图](https://example.test/a.png)`
- **THEN** the panel shows `示意图`, contains no `img` element from the reply, and makes no request to `example.test`

#### Scenario: Link as text and URL

- **WHEN** a reply contains `[文档](https://example.test/doc)`
- **THEN** the panel shows `文档` followed by `https://example.test/doc` as plain text, and contains no `a` element from the reply

### Requirement: Chat edits are saved by autosave

Autosave SHALL NOT save the map while a chat session runs. When the session ends, the map SHALL be saved through the existing autosave path.

#### Scenario: Chat edit saved

- **WHEN** a chat turn adds a node and the user reloads after the save settles
- **THEN** the reloaded map contains the new node, and opening the panel lists the turn

### Requirement: 加载更早 loads the next older page

While the oldest page the panel lists has an older page, which is when the read that returned it answered `hasMore` `true` (`chat-history` "History read route"), the panel SHALL show a button 加载更早 directly above the oldest listed entry. The button SHALL NOT be shown in any other state: before the newest page is loaded, when that read answered `hasMore` `false`, and after 清空对话 emptied the list.

Activating the button SHALL send one history read with the Session binding and with `before` set to the `id` of the oldest listed entry, turn or summary divider. When the read answers, the panel SHALL list the entries of that page above the entries listed before, in the page's order, and SHALL show the button again only when the answer's `hasMore` is `true`. Every entry listed before SHALL stay listed, and a turn settled since the read started SHALL stay at the end of the list. Where the list stands afterwards is defined in "The list follows the newest turn".

An older page SHALL be listed only in the list it was read for. An answer that arrives after the panel was closed, after 清空对话 emptied the list or after another map loaded SHALL be dropped: none of its entries is listed, also when the panel is open again by the time it arrives. From the moment the panel is reopened the button SHALL be enabled and read 加载更早.

#### Scenario: Shown only while an older page exists

- **WHEN** the user opens the panel on a map with 51 stored turns, and another time on a map with 50 stored turns
- **THEN** the first panel lists turns 2 to 51 with 加载更早 above turn 2, and the second lists all 50 turns with no 加载更早

#### Scenario: Load every older page

- **WHEN** a map has 120 stored turns, the user opens the panel and activates 加载更早, and after that page is listed activates it again
- **THEN** the first activation sends one history read with `before` set to the `id` of turn 71, after which the panel lists turns 21 to 120 with 加载更早 above turn 21
- **AND** the second activation sends one history read with `before` set to the `id` of turn 21, after which the panel lists turns 1 to 120 and shows no 加载更早

#### Scenario: A divider can be the oldest entry

- **WHEN** a map's stored history is turns 1 to 50, a summary and turns 51 to 100, and the user opens the panel and activates 加载更早
- **THEN** before the activation the panel lists the divider `以上对话已总结` and then turns 51 to 100, with 加载更早 above the divider
- **AND** the read carries `before` set to the `id` of that summary entry, after which the panel lists turns 1 to 50, the divider and turns 51 to 100, with no 加载更早

#### Scenario: A turn settled since the read stays at the end

- **WHEN** the panel lists turns 71 to 120, the user activates 加载更早, then sends `你好` with the mock provider, and the turn ends with `done` before the older page answers
- **THEN** after the older page answers the panel lists turns 21 to 120 and then the `你好` turn as its last entry

#### Scenario: A cleared history offers no older page

- **WHEN** the panel lists turns 71 to 120 with 加载更早, and the user presses 清空对话 and confirms with 清空
- **THEN** the list is empty and no 加载更早 is shown

#### Scenario: An older page that arrives after the panel closed is dropped

- **WHEN** the panel lists turns 71 to 120, the user activates 加载更早, closes the panel while that read is in flight, the read then answers, and the user opens the panel again
- **THEN** the panel lists turns 71 to 120 only, with an enabled button 加载更早 above turn 71

#### Scenario: An older page that arrives after the history was cleared is dropped

- **WHEN** the panel lists turns 71 to 120, the user activates 加载更早 and, while that read is in flight, presses 清空对话 and confirms with 清空, the clear request succeeds, and the older page answers after it
- **THEN** the list is empty and stays empty, and no 加载更早 is shown

#### Scenario: An older page that arrives after another map opened is dropped

- **WHEN** the panel of map A lists turns 71 to 120, the user activates 加载更早, goes to map B while that read is in flight and opens the panel there, and the read then answers
- **THEN** the panel lists only B's entries and none of A's

### Requirement: 加载更早 shows when it is reading and when it cannot be used

While an older-page read is in flight, the button SHALL read `正在加载…` and SHALL be disabled. While a chat turn is pending and while a confirmed 清空对话 request is in flight, the button SHALL be disabled; unless an older-page read is in flight too, it SHALL keep the label 加载更早. A disabled button SHALL send no read. In every other state in which the button is shown it SHALL be enabled and read 加载更早, also while a Generate, Grow or Import session runs.

#### Scenario: Label and state during the read

- **WHEN** the user activates 加载更早 and the read has not answered yet
- **THEN** the button reads `正在加载…` and is disabled, and exactly one history read with `before` has been sent
- **AND** once the read answers with `hasMore` `true`, the button reads 加载更早 and is enabled

#### Scenario: Disabled while a chat turn is pending

- **WHEN** the panel shows 加载更早 and the user sends a message
- **THEN** 加载更早 is disabled and reads 加载更早 until the session ends, and is enabled after `done`

#### Scenario: Disabled while the history is being cleared

- **WHEN** the panel shows 加载更早, the user confirms 清空对话 with 清空, and the clear request has not answered yet
- **THEN** 加载更早 is disabled
- **AND** when the clear request then fails, the list keeps its entries and 加载更早 is enabled again

#### Scenario: Another AI session does not disable it

- **WHEN** the panel shows 加载更早 and a Grow session runs
- **THEN** 加载更早 is enabled, and activating it sends one history read with `before`

### Requirement: A failed older-page read is shown inside the panel

When an older-page read fails for any reason other than a 401 answer, the panel SHALL show `读取更早的对话失败，请重试` inside the panel, above the message input, where "Chat notices use fixed texts" places a chat failure that happens while the panel is open. The text SHALL NOT be raised as an editor notice. The list SHALL be unchanged, and the button SHALL be enabled again with the label 加载更早; activating it SHALL send the read again with the same `before`.

The text SHALL have no dismiss control. It SHALL stay until the first of these: the next activation of 加载更早, the panel being closed, or a successful 清空对话. A sent message, a newer chat failure and a failed 清空对话 SHALL NOT remove it. A read that fails after the panel was closed, after the history was cleared or after another map loaded SHALL show nothing. The text is not a chat failure notice: what "Chat notices use fixed texts" states for a chat failure notice is unchanged by it.

When the read answers 401, the editor SHALL show the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` as an editor notice without navigating, as the first history read does. The panel SHALL NOT show `读取更早的对话失败，请重试`, the list SHALL be unchanged, and the button SHALL be enabled again.

#### Scenario: Older-page read fails

- **WHEN** the panel lists turns 71 to 120, the user activates 加载更早, and the read fails with a network error
- **THEN** `读取更早的对话失败，请重试` is shown inside the panel above the message input, no editor notice is shown, the panel still lists turns 71 to 120, and the button reads 加载更早 and is enabled

#### Scenario: Retry after a failure

- **WHEN** `读取更早的对话失败，请重试` is shown and the user activates 加载更早 again, and this read answers
- **THEN** the text is gone from the moment of the activation, one more history read with `before` set to the `id` of turn 71 is sent, and the panel lists turns 21 to 120

#### Scenario: Closing the panel removes the text

- **WHEN** `读取更早的对话失败，请重试` is shown and the user closes the panel and opens it again
- **THEN** the panel does not show `读取更早的对话失败，请重试`

#### Scenario: A successful 清空对话 removes the text

- **WHEN** `读取更早的对话失败，请重试` is shown and the user presses 清空对话 and confirms with 清空, and the clear request succeeds
- **THEN** the list is empty and the panel does not show `读取更早的对话失败，请重试`

#### Scenario: The text has no dismiss control and outlives a sent message

- **WHEN** `读取更早的对话失败，请重试` is shown, and the user sends a message whose turn ends with `done`, and then confirms 清空对话 and the clear request fails
- **THEN** the text is still shown after the turn and after the failed clear, and it holds no control named 关闭提示 or any other control

#### Scenario: Failure after the panel closed

- **WHEN** the user activates 加载更早, closes the panel while the read is in flight, the read then fails with a network error, and the user opens the panel again
- **THEN** `读取更早的对话失败，请重试` is shown neither inside the panel nor as an editor notice

#### Scenario: Older-page read with an ended session

- **WHEN** the user activates 加载更早 and the read answers 401 `unauthenticated`
- **THEN** `登录已过期，请在新标签页重新登录后继续编辑` is shown as an editor notice, the panel does not show `读取更早的对话失败，请重试`, the list is unchanged, and the button reads 加载更早 and is enabled
