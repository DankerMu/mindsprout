## ADDED Requirements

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

## MODIFIED Requirements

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
