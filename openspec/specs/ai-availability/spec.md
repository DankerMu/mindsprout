# ai-availability Specification

## Purpose

Tell the editor whether any AI provider is configured for the signed-in user before the first AI request: the status route, and the `AI 未配置` state the editor shows from the route's answer.

## Requirements

### Requirement: AI status route

`GET /api/ai/status` SHALL verify the session itself, with the Session binding rule of every other route (`account-auth` "Deferred map operations remain bound to the invoking account"). Without a valid session, or with a present Session binding header that differs from the session's exact username, including an empty one, it SHALL answer 401 `{ "error": "unauthenticated" }`.

Otherwise it SHALL answer 200 with a JSON object that holds exactly `available`, a boolean:

- `available` SHALL be `false` exactly when resolving the provider for the signed-in user (`ai-provider` "The provider is resolved per user without fallback") reports `ai-unavailable`: no user configuration and no platform provider.
- In every other case `available` SHALL be `true`. This includes a user configuration that cannot be read (`provider-settings-unavailable`); the first AI request reports that failure as its own capability defines.

The route SHALL call no provider and SHALL send no request to a user's endpoint.

#### Scenario: Platform provider configured

- **WHEN** `AI_PROVIDER=anthropic` is configured and a signed-in user without a provider configuration requests `GET /api/ai/status`
- **THEN** the response is 200 `{ "available": true }`

#### Scenario: Mock provider configured

- **WHEN** `AI_PROVIDER=mock` is configured and a signed-in user requests the status
- **THEN** the response is 200 `{ "available": true }`

#### Scenario: User configuration without a platform provider

- **WHEN** `AI_PROVIDER` is unset and a signed-in user with a usable provider configuration requests the status
- **THEN** the response is 200 `{ "available": true }`, and no request reaches the user's endpoint

#### Scenario: Nothing configured

- **WHEN** `AI_PROVIDER` is unset and a signed-in user without a provider configuration requests the status
- **THEN** the response is 200 `{ "available": false }`

#### Scenario: Key cannot be decrypted

- **WHEN** `AI_PROVIDER` is unset and a signed-in user whose stored key cannot be decrypted requests the status
- **THEN** the response is 200 `{ "available": true }`, and no provider is called

#### Scenario: Secret removed after saving

- **WHEN** the encryption secret is unset and a signed-in user with a stored configuration requests the status
- **THEN** the response is 200 `{ "available": true }`

#### Scenario: Signed out

- **WHEN** a request without a session cookie requests the status
- **THEN** the response is 401 `unauthenticated`

#### Scenario: Binding mismatch

- **WHEN** a signed-in user's status request carries a Session binding for a different username
- **THEN** the response is 401 `unauthenticated`

### Requirement: AI status published contract matches

`schemas/openapi.yaml` SHALL describe `GET /api/ai/status` with its 200 body, whose only property is the required boolean `available`, and its 401 answer. `smoke/api.hurl` SHALL exercise the 401 case and the 200 case. The key-route inventory of `constraints.yaml` SHALL list `/api/ai/status` as covered by smoke.

#### Scenario: Status contract snapshot

- **WHEN** the contract tests run
- **THEN** the published OpenAPI snapshot includes `/api/ai/status` with the 200 body and the 401 answer, and matches the document

#### Scenario: Status smoke against the verification server

- **WHEN** `pnpm smoke` runs against the server started with `pnpm dev:bg`
- **THEN** the status request without a session answers 401 `unauthenticated`, and the smoke user's status request answers 200 `{ "available": true }` with no real provider call

#### Scenario: Key-route inventory lists the status route

- **WHEN** the key-route inventory of `constraints.yaml` is read
- **THEN** it holds `/api/ai/status` with the status `covered by smoke/api.hurl`

### Requirement: The editor asks for the AI status once when it opens a map

When the editor opens a map, it SHALL send exactly one `GET /api/ai/status` request, with the Session binding as map requests carry it. It SHALL NOT repeat the request during that editor visit, whatever the answer and whether or not it failed.

The editor SHALL NOT wait for the answer: the map SHALL render and be editable while the request is pending, and until an answer arrives every AI entry SHALL be offered as when AI is available.

- **`{ "available": false }`.** The editor SHALL be in the AI-unavailable state from the moment the answer arrives, for the rest of the editor visit, as after an AI request that answered `ai-unavailable`. The answer SHALL raise no notice.
- **`{ "available": true }`.** The answer SHALL change nothing. It SHALL NOT end an AI-unavailable state that an AI request of the same visit already set.
- **A failed status request.** A network failure, an answer other than 200, a 401 included, or a 200 body that is not the object above SHALL change nothing, SHALL raise no notice and SHALL NOT be retried. A 401 SHALL NOT raise the session-expiry notice. The first AI request then decides, as without this capability: an `ai-unavailable` answer to it sets the state as the requirements listed in "A negative status answer shows every AI 未配置 state before any AI request" define.

The status request SHALL NOT start an AI session and SHALL NOT lock editing.

#### Scenario: One status request per opened map

- **WHEN** the user opens a map, edits it by hand and opens the chat panel
- **THEN** exactly one `GET /api/ai/status` request was sent

#### Scenario: Available answer

- **WHEN** the user opens a newly created map and the status answers `{ "available": true }`
- **THEN** the empty-canvas form offers Generate, and no notice is shown

#### Scenario: Unavailable answer raises no notice

- **WHEN** the user opens a map and the status answers `{ "available": false }`
- **THEN** no notice is shown and no AI request was sent

#### Scenario: Status request fails

- **WHEN** the user opens a newly created map and the status request fails with a network error
- **THEN** no notice is shown, the empty-canvas form offers Generate, and no second status request is sent

#### Scenario: The map renders before the status answers

- **WHEN** the user opens a newly created map and the status answer is held back
- **THEN** the map is rendered, the empty-canvas form offers Generate and does not show `AI 未配置`, and adding a child with Tab works
- **AND** when the held answer then arrives as `{ "available": false }`, the form shows `AI 未配置` from that moment

#### Scenario: Status request answers 401

- **WHEN** the user opens a map, the map read succeeds and the status request answers 401 `unauthenticated`
- **THEN** no notice is shown, the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` included, no AI entry shows `AI 未配置`, and no second status request is sent

#### Scenario: First AI request decides after a failed status request

- **WHEN** the status request answered 500, and the user then submits a topic and the server answers 503 `ai-unavailable`
- **THEN** the empty-canvas form shows `AI 未配置`

#### Scenario: A late available answer does not undo an unavailable state

- **WHEN** a Grow request answered `ai-unavailable` before the status answer arrived, and the status then answers `{ "available": true }`
- **THEN** the `AI 生长` submenu stays disabled for the rest of the visit

### Requirement: A negative status answer shows every AI 未配置 state before any AI request

For each requirement below, a status answer `{ "available": false }` ("The editor asks for the AI status once when it opens a map") SHALL count as an earlier AI request of this editor visit that answered `ai-unavailable`. Each surface SHALL therefore show its unavailable state without any Generate, Grow, Import or Chat request having been sent:

| surface           | requirement that defines its unavailable state                                                                                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| empty-canvas form | `topic-generation` "Generation failure notices use fixed texts" (the form shows `AI 未配置`); `text-import` "The empty-canvas form imports pasted text" (导入 is not enabled)                                                              |
| chat panel        | `chat-panel` "The panel shows when AI is unavailable" (the panel shows `AI 未配置` and 发送 is disabled)                                                                                                                                   |
| node menu         | `node-grow` "Grow is offered on any single node" (`AI 生长` is disabled); `text-import` "The node menu imports pasted text under a node" (导入文本… is disabled); `canvas-editing` "Context menu" (both items show the reason `AI 未配置`) |
| Grow shortcut     | `node-grow` "Ctrl/Cmd+Enter expands the selected node" (the shortcut has the menu item's enablement and does nothing)                                                                                                                      |

Those requirements are otherwise unchanged. The failure notices they define for an AI request that answers `ai-unavailable` (`生长失败：AI 未配置`, `导入失败：AI 未配置`, `对话失败：AI 未配置`) SHALL NOT be raised by the status answer.

#### Scenario: Empty-canvas form

- **WHEN** the user opens a newly created map and the status answers `{ "available": false }`
- **THEN** the empty-canvas form shows `AI 未配置`, and no generate or import request was sent

#### Scenario: Chat panel

- **WHEN** the status answered `{ "available": false }` and the user opens the chat panel
- **THEN** the panel shows `AI 未配置`, 发送 is disabled, no chat request was sent, and `对话失败：AI 未配置` is shown neither inside the panel nor as an editor notice

#### Scenario: Node menu

- **WHEN** the status answered `{ "available": false }` and the user right-clicks a node while nothing else is selected
- **THEN** `AI 生长` and 导入文本… are disabled and each shows the reason `AI 未配置`

#### Scenario: Grow shortcut

- **WHEN** the status answered `{ "available": false }`, one node is selected and the user presses Ctrl/Cmd+Enter
- **THEN** no grow request is sent and no notice is shown

#### Scenario: Populated map

- **WHEN** the user opens a map that already has nodes and the status answers `{ "available": false }`
- **THEN** the node menu and the chat panel show their `AI 未配置` states although no AI request was sent in this visit
