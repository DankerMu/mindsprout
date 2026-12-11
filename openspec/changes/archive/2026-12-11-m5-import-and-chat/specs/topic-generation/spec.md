## ADDED Requirements

### Requirement: Generation failure notices use fixed texts

Generation failures SHALL show a notice built from this table:

| code             | text                              |
| ---------------- | --------------------------------- |
| `timeout`        | `生成超时，请重试`                |
| `provider-error` | `AI 服务出错，请稍后重试`         |
| `invalid-output` | `AI 返回的内容无法使用，请重试`   |
| `refused`        | `AI 拒绝了这个主题，请换一个主题` |
| `network`        | `网络连接失败，请检查网络后重试`  |

The prefix SHALL be `生成失败：` when no op was applied, and `生成中断：` when ops were applied.

When the failing provider is the user's own configuration (stream error `source: "user"`), the notice SHALL end with the suffix `（使用的是你在设置页配置的模型，请检查设置）`.

The following server answers have their own handling, and in each of them the map SHALL be unchanged:

- `ai-unavailable`: the form SHALL show `AI 未配置` for the rest of the editor visit (until the user leaves the editor).
- `provider-settings-unavailable`: the editor SHALL show the notice `生成失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置`. The topic form SHALL stay available.
- `unauthenticated`: the editor SHALL show the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑` without navigating.

#### Scenario: AI unavailable

- **WHEN** the user submits a topic and the server answers 503 `ai-unavailable`
- **THEN** the editor shows `AI 未配置`, the map is unchanged, and no undo entry exists

#### Scenario: User configuration unavailable

- **WHEN** the user submits a topic and the server answers 503 `provider-settings-unavailable`
- **THEN** the notice reads `生成失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置`, the map is unchanged, and the topic form can be submitted again

#### Scenario: User provider error

- **WHEN** the stream ends with an `error` event `provider-error` and `source: "user"` before any op
- **THEN** the notice reads `生成失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）`

#### Scenario: Session expired at submit

- **WHEN** the user submits a topic and the server answers 401
- **THEN** the session-expiry notice appears, the page does not navigate, and the map is unchanged

#### Scenario: Network failure

- **WHEN** the request fails before any response
- **THEN** the notice reads `生成失败：网络连接失败，请检查网络后重试`

## MODIFIED Requirements

### Requirement: Topic input appears only on an empty map

The editor SHALL show a form with two modes, 主题 and 粘贴文本, while the map is empty, meaning the primary root has no children and the map has no floating roots. The form SHALL open in the 主题 mode, which shows a topic input with a Generate action. The 粘贴文本 mode's input, action and session are defined by `text-import`.

- **Enablement.** Generate SHALL be enabled only when the trimmed topic is 1–200 UTF-16 code units long and no AI session (Generate, Grow, Import or Chat) is running.
- **While a session runs.** The inputs SHALL be read-only, and neither Generate nor 导入 SHALL be offered.
- **Leaving the empty state.** The form, in either mode, SHALL disappear as soon as the map is no longer empty.
- **Stop.** A Stop control, separate from the form, SHALL be visible for the whole generation, including after the first op.
- **Manual editing.** Manual editing of an empty map SHALL remain available while no session runs.

#### Scenario: New map

- **WHEN** a user opens a newly created map
- **THEN** the form is shown in the 主题 mode with the topic input and Generate action visible, and the 粘贴文本 mode can be chosen

#### Scenario: Non-empty map

- **WHEN** the primary root has a child or a floating root exists
- **THEN** the form is not shown in either mode

#### Scenario: Invalid topic cannot be submitted

- **WHEN** the input is blank or its trimmed text exceeds 200 code units
- **THEN** Generate is disabled and no request is sent

#### Scenario: Double submit

- **WHEN** the user submits a topic and submits again before the first op arrives
- **THEN** exactly one request is sent

#### Scenario: Grow on an empty root

- **WHEN** the user runs 展开 on the primary root of an empty map
- **THEN** Generate is not offered while that session runs, and the form disappears once the first children appear

#### Scenario: Import from the empty-canvas form

- **WHEN** the user starts an import from the 粘贴文本 mode
- **THEN** Generate is not offered while that session runs, and the form disappears once the first children appear

#### Scenario: Chat on an empty map

- **WHEN** a Chat session runs on an empty map
- **THEN** neither Generate nor 导入 is offered until the session ends

## REMOVED Requirements

### Requirement: Failure notices use fixed texts

**Reason**: The daily quota is removed (design D2), so the server no longer answers 429 `quota-exceeded` and the quota notice has no trigger. A MODIFIED block cannot drop its "Quota exceeded" scenario, so the requirement is replaced under a new header.

**Migration**: Replaced by "Generation failure notices use fixed texts", which keeps the code table, prefixes, user-source suffix and the `ai-unavailable`, `provider-settings-unavailable` and `unauthenticated` handling unchanged. The quota notice has no successor; the provider-side spending cap replaces the quota.
