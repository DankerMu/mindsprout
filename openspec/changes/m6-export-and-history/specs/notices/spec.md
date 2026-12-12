## ADDED Requirements

### Requirement: A truncated AI session raises an info notice

When a Generate, Grow or Import session ends with a `done` event whose `truncated` is `true` (`ai-generate-api`, `ai-grow-api` and `ai-import-api`, the requirement that defines each route's terminal event), the editor SHALL raise the notice `AI 输出超出上限，超出的部分未加入导图`. Its level SHALL be `info`, in addition to the notices that "The editor shows one levelled notice at a time" lists for that level. It SHALL be raised once per session, when the session ends.

The notice SHALL NOT be raised in any of these cases:

- **Not truncated.** The session ends with `done` and `truncated` is `false`.
- **Error.** The session ends in an error: a stream `error` event, a request that fails, a stream that ends without a terminal event, or a rejected op. Only the failure notice of the session's capability (`topic-generation`, `node-grow`, `text-import`) is raised, whether or not ops were applied.
- **Stopped.** The user stops the session or leaves the editor while it runs. No notice is raised.
- **Empty condense.** A 精简 session completes without any op. The notice is `精简完成：没有可精简的内容` (`node-grow` "Condense that keeps everything changes nothing"), also when `truncated` is `true`.
- **Chat.** A Chat session never raises it, in the panel or as an editor notice.

#### Scenario: Truncated generation

- **WHEN** the user submits the topic `mock:over-cap` with the mock provider and the session ends
- **THEN** the notice `AI 输出超出上限，超出的部分未加入导图` is shown with `data-level="info"`, it holds neither 撤销并重试 nor a 重新登录 link, and the generated nodes stay in the map

#### Scenario: Truncated Grow

- **WHEN** a 展开 session applies one op and its stream ends with `done` and data `{"truncated":true}`
- **THEN** the notice `AI 输出超出上限，超出的部分未加入导图` is shown with `data-level="info"`

#### Scenario: Truncated import

- **WHEN** an import session applies its ops and its stream ends with `done` and data `{"truncated":true}`
- **THEN** the notice `AI 输出超出上限，超出的部分未加入导图` is shown with `data-level="info"`

#### Scenario: Output within the caps

- **WHEN** the user submits an ordinary topic with the mock provider and the stream ends with `done` and data `{"truncated":false}`
- **THEN** no notice is shown

#### Scenario: Error shows only the failure notice

- **WHEN** a Generate stream applies two ops and then ends with an `error` event `provider-error`
- **THEN** the only notice is `生成中断：AI 服务出错，请稍后重试` with `data-level="error"`

#### Scenario: Stopped session

- **WHEN** the user submits the topic `mock:over-cap` and presses Stop after the first op was applied
- **THEN** no notice is shown

#### Scenario: Empty condense wins

- **WHEN** a 精简 session's stream carries no op and ends with `done` and data `{"truncated":true}`
- **THEN** the notice `精简完成：没有可精简的内容` is shown, and `AI 输出超出上限，超出的部分未加入导图` is not

#### Scenario: Chat never raises it

- **WHEN** a chat turn adds a node and its stream ends with `done`
- **THEN** `AI 输出超出上限，超出的部分未加入导图` is shown neither inside the panel nor as an editor notice
