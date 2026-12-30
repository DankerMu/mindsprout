## MODIFIED Requirements

### Requirement: The header holds its controls in a fixed order

At a viewport width of 640 px or more, the editor header SHALL hold, in this order:

1. the 返回导图列表 link (`map-library`);
2. the map title;
3. the save status (`map-persistence`);
4. the AI status ("The AI status has a reserved place");
5. the other header controls in order, 导出, 版本 and 视图与操作;
6. the 对话 button (`chat-panel`);
7. the session menu.

Below 640 px the header is defined by `responsive-viewing`.

#### Scenario: Header order at desktop width

- **WHEN** a map is open at a viewport 1280 px wide
- **THEN** the header shows, in order, the 返回导图列表 link, the map title, the save status, the AI status place, 导出, 版本, 视图与操作, the 对话 button and the session menu

## ADDED Requirements

### Requirement: Layout and regeneration share an actions menu

At 640 px and above, 视图与操作 SHALL open a menu after 版本 and before 对话. Below 640 px it SHALL be a submenu of 更多 immediately before the final 导出 and 版本 entries. In either place, expose the three mutually exclusive layouts in the order LR, TB, BOTH with the active one marked, then 重新生成. The shared menu SHALL support keyboard selection and Escape. Dismissal SHALL return focus to the header trigger at that width. The commands SHALL NOT interrupt a drag, text edit, restore, pending material plan, open dialog or AI session. A blocked command SHALL have no side effect. 重新生成 SHALL also be disabled with the reason AI 未配置 once `ai-availability` reports an unavailable state for the visit. Manual layout selection SHALL remain available without AI.

Below 640 px, while either drawer is open, 重新生成 SHALL be disabled with the accessible reason 请先关闭对话或备注 when AI is available. AI 未配置 takes precedence when unavailable. 更多 and the header Stop remain operable. Attempting the disabled command SHALL NOT close the drawer, commit a draft, move focus to the canvas or start a request. Normal drawer dismissal and note commit follow `responsive-viewing`. Recheck availability after dismissal.

#### Scenario: Regeneration from an open chat drawer

- **WHEN** at 390 px the user opens 更多 and 视图与操作 by keyboard with the chat drawer open and AI available
- **THEN** 重新生成 is disabled with the drawer reason, Escape dismisses the menus without losing the chat draft and focus returns to 更多 with the drawer still open

#### Scenario: Regeneration from an open note drawer

- **WHEN** at 390 px a single node's note drawer is open and the user inspects 重新生成 with the keyboard, closes the menus and closes the drawer using 关闭备注
- **THEN** the disabled command opens no modal, the drawer closes by its own control and a changed note commits exactly once
- **AND** if the editor is otherwise idle and AI is available, choosing 重新生成 from 更多 now opens the topic dialog

#### Scenario: Narrow header

- **WHEN** the user opens 更多 with the keyboard at 390 px
- **THEN** 视图与操作 opens a submenu with the same choices as at 640 px, it adds no header-row button and closing both menus returns focus to 更多

#### Scenario: AI unavailable

- **WHEN** the editor receives a negative status or an AI request answers `ai-unavailable`
- **THEN** 重新生成 is disabled for this visit and the user can still switch from LR to TB outside an active operation

#### Scenario: Busy editor

- **WHEN** a drag, edit, restore, preparation or an AI session owns the editor and the user tries either command
- **THEN** no layout change, dialog or additional request occurs
