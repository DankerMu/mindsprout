## MODIFIED Requirements

### Requirement: Settings page

`/settings` SHALL require a signed-in session and SHALL show:

- which source generation currently uses: `当前使用：平台默认模型` or `当前使用：自定义模型`;
- a form with protocol choices `OpenAI 兼容` and `Anthropic 原生`, `Base URL`, `API Key`, `模型`, `上下文长度（tokens）`, and the actions `测试连接`, `保存` and `清除配置`;
- the hint `Ollama：填写部署服务器能访问到的地址（如 http://<主机>:11434/v1），Key 可留空；需要支持工具调用的模型`.

Further rules:

- The form SHALL lay out one field per row, each with its label above it: `协议` (the two protocol choices), `Base URL`, `API Key`, `模型` and `上下文长度（tokens）`. `Base URL` and `模型` SHALL always be marked as required, and `API Key` SHALL be marked as required while the protocol is `Anthropic 原生`; `上下文长度（tokens）` SHALL NOT be. The mark is `*` in the label together with the input's required state. It SHALL NOT bring native validation that pre-empts a message this requirement or "Base URL rejection message states the whole rule" pins: an empty `Base URL` still shows the Base URL rejection message.
- The key input SHALL never be filled with a stored key. While the protocol and base URL equal the stored ones and a key is stored, its placeholder SHALL be `已设置，留空保持不变`.
- The `上下文长度（tokens）` input SHALL be optional. Its help text SHALL tell the user to enter the model's real context limit and SHALL state that an empty field means 500 000. The input SHALL show the stored context length, and SHALL be empty when none is stored. An empty input SHALL send no context length; any other value that reads as a finite number SHALL be sent as that JSON number, and the server checks its range. A value that does not read as a finite number SHALL NOT be sent: Test and Save show `填写的内容不符合要求，请检查后重试` beside the input and keep the form values.
- Test results SHALL read `连接成功`, `认证失败，请检查 API Key`, `无法连接，请检查 Base URL`, `连接超时（15 秒）` or `请求失败（HTTP <status>）`.
- Save SHALL confirm with `已保存`, and Clear with `已清除，将使用平台默认模型`.
- Pressing `清除配置` SHALL open the shared confirmation dialog (`ui-foundation`) before anything is sent. The dialog SHALL ask `确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型` and offer the buttons `清除` and `取消`. `清除` SHALL send the Clear request. `取消` SHALL send nothing and SHALL change neither the stored configuration nor the form values.
- Failed settings requests SHALL show:
  - 400 or 413: `填写的内容不符合要求，请检查后重试`;
  - `Anthropic 原生` with an empty key that cannot be kept: `Anthropic 原生协议需要填写 API Key`, without sending;
  - 503 `provider-settings-unavailable` from Test: `已保存的 Key 无法使用，请重新填写 API Key`;
  - 401: `登录已过期，请在新标签页重新登录后继续编辑`;
  - 500 or a network failure: `操作失败，请稍后重试`.
    The form values SHALL be kept.
- A message raised by a check made before sending SHALL appear beside the field it concerns, and not under the form:
  - the Base URL rejection message ("Base URL rejection message states the whole rule"): beside `Base URL`;
  - `Anthropic 原生协议需要填写 API Key`: beside `API Key`;
  - `填写的内容不符合要求，请检查后重试` for a context length that does not read as a finite number: beside `上下文长度（tokens）`.
- At most one field message SHALL show at a time. The checks run in the order Base URL, API Key, context length, and the first one that fails gives the message. The next submit, by `测试连接` or `保存`, SHALL clear the field message before the checks run again.
- The message of a failed request (400, 413, 503 `provider-settings-unavailable`, 401, 500 or a network failure), a test result, and the Save and Clear confirmations SHALL appear under the form. A 400 or 413 answer names no field, so `填写的内容不符合要求，请检查后重试` after a sent request is shown under the form.
- When `available` is `false`, the page SHALL show `服务器未配置加密密钥，暂时无法使用自定义模型` and SHALL disable every action except Clear.
- The account menu SHALL link to the page as `模型设置`.
- The first-party form SHALL capture `mindsprout_session_binding` once when it mounts and send that exact value in `x-mindsprout-session-binding` on its initial GET and every Test, Save and Clear request. If the cookie is absent, the header SHALL be present with an empty value. A later cookie change SHALL NOT change the mounted form's binding.

#### Scenario: Save, test and clear

- **WHEN** a user fills the form, tests, saves, then presses `清除配置` and confirms with `清除`
- **THEN** the page shows `连接成功`, then `已保存` with `当前使用：自定义模型`, then `已清除，将使用平台默认模型` with `当前使用：平台默认模型`

#### Scenario: Reload after saving a key

- **WHEN** a user saves a configuration with a key and reloads the page
- **THEN** the key input is empty with the placeholder `已设置，留空保持不变`

#### Scenario: Context length round trip

- **WHEN** a user enters `128000` in `上下文长度（tokens）`, saves and reloads the page
- **THEN** the input shows `128000`

#### Scenario: Empty context length

- **WHEN** a user leaves `上下文长度（tokens）` empty and saves
- **THEN** the saved configuration reads back with `contextTokens: null`, and after a reload the input is empty

#### Scenario: Out-of-range context length

- **WHEN** a user enters `999` in `上下文长度（tokens）` and presses Save
- **THEN** the server answers 400, the page shows `填写的内容不符合要求，请检查后重试` under the form, and the form keeps its values

#### Scenario: Context length that is not a number

- **WHEN** a user enters `abc` in `上下文长度（tokens）` of an otherwise valid form and presses Test or Save
- **THEN** `填写的内容不符合要求，请检查后重试` appears beside `上下文长度（tokens）` and not under the form, no request is sent, and the form keeps its values

#### Scenario: Unavailable

- **WHEN** the server has no encryption secret
- **THEN** the page shows `服务器未配置加密密钥，暂时无法使用自定义模型`, and only `清除配置` is enabled

#### Scenario: Anthropic endpoint change without a key in the form

- **WHEN** a user with a stored `anthropic` configuration changes the base URL, leaves the key empty and presses Save
- **THEN** the page shows `Anthropic 原生协议需要填写 API Key` beside `API Key`, no request is sent, and the form keeps its values

#### Scenario: Invalid raw base URL in the form

- **WHEN** a user presses Test or Save with leading/trailing whitespace, a control character, a query or a fragment in Base URL
- **THEN** the form shows a validation message naming Base URL beside `Base URL`, sends no request and keeps every entered value

Single-line browser inputs sanitize CR/LF before React receives the value. Raw-newline rejection SHALL be proven at the domain and API boundaries, not by fabricating an unrepresentable form state.

#### Scenario: Save fails

- **WHEN** saving answers 500
- **THEN** the page shows `操作失败，请稍后重试` and keeps the form values

#### Scenario: Session expired while saving

- **WHEN** saving answers 401
- **THEN** the page shows `登录已过期，请在新标签页重新登录后继续编辑` without navigating

#### Scenario: Account switches in another tab

- **WHEN** account A's settings form is mounted, then the browser session switches to account B before A's stale form saves, tests or clears
- **THEN** the stale request carries A's mount-time binding, the server answers 401 `unauthenticated`, and B's configuration is unchanged

#### Scenario: Binding cookie absent

- **WHEN** the first-party form mounts without a session-binding cookie
- **THEN** its initial GET and every mutation still include `x-mindsprout-session-binding` with an empty value

#### Scenario: Fields, labels and hint

- **WHEN** a signed-in user opens `/settings`
- **THEN** `协议`, `Base URL`, `API Key`, `模型` and `上下文长度（tokens）` each take one row with the label above the field, `Base URL` and `模型` are marked as required with `*` in their labels, and `上下文长度（tokens）` is not
- **AND** the page shows the hint `Ollama：填写部署服务器能访问到的地址（如 http://<主机>:11434/v1），Key 可留空；需要支持工具调用的模型`

#### Scenario: Empty Base URL shows the Base URL message

- **WHEN** a user leaves `Base URL` empty and presses Test or Save
- **THEN** the Base URL rejection message appears beside `Base URL`, and no request is sent

#### Scenario: API Key is required under the Anthropic protocol

- **WHEN** a user chooses `Anthropic 原生`, and then chooses `OpenAI 兼容`
- **THEN** `API Key` is marked as required while `Anthropic 原生` is chosen and is not marked while `OpenAI 兼容` is chosen

#### Scenario: One field message at a time

- **WHEN** a user leaves `Base URL` empty, enters `abc` in `上下文长度（tokens）` and presses Save
- **THEN** only the Base URL rejection message is shown, beside `Base URL`
- **AND** after the user enters a valid Base URL and presses Save again, the Base URL message is gone and `填写的内容不符合要求，请检查后重试` is shown beside `上下文长度（tokens）`

#### Scenario: Clear asks for confirmation

- **WHEN** a user with a stored configuration presses `清除配置`
- **THEN** the shared confirmation dialog shows `确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型` with the buttons `清除` and `取消`, and no request has been sent

#### Scenario: Clear is cancelled

- **WHEN** a user with a stored configuration presses `清除配置` and chooses `取消`
- **THEN** no request is sent, the page still shows `当前使用：自定义模型`, and the form keeps its values

#### Scenario: Clear is confirmed

- **WHEN** a user with a stored configuration presses `清除配置` and chooses `清除`
- **THEN** one Clear request is sent, and the page shows `已清除，将使用平台默认模型` with `当前使用：平台默认模型`
