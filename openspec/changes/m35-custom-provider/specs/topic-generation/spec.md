## MODIFIED Requirements

### Requirement: Failure notices use fixed texts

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
