## MODIFIED Requirements

### Requirement: A user has at most one provider configuration

Each user SHALL have zero or one provider configuration. It consists of:

- a protocol, either `anthropic` or `openai-compatible`;
- an `http` or `https` base URL of at most 2048 UTF-16 code units, with no leading/trailing whitespace, no control characters, and no `?` query or `#` fragment;
- a non-blank model of 1–200 code units;
- an optional API key of at most 1024 code units;
- an optional context length `contextTokens`: a JSON integer from 1 000 to 10 000 000 tokens inclusive.

An `anthropic` configuration SHALL have a key. No value SHALL be trimmed or normalised. A request with an unknown field, a missing field or an out-of-bounds value SHALL be rejected with `invalid-input` and SHALL change nothing.

A `contextTokens` that is absent or `null` SHALL mean that no context length is set. A context length given as a string or as a non-integer number SHALL be rejected with `invalid-input`. Each save SHALL replace the stored context length with the one supplied, so a save without one leaves none stored. A configuration without a stored context length SHALL use 500 000 tokens as its context length (`ai-context-budget`).

#### Scenario: Ollama-style configuration without a key

- **WHEN** a user saves protocol `openai-compatible`, base URL `http://localhost:11434/v1`, model `qwen2.5` and an empty key
- **THEN** the configuration is saved with no key, and reading it back shows `hasKey: false`

#### Scenario: Anthropic without a key

- **WHEN** a user with no stored configuration saves protocol `anthropic` with an empty key
- **THEN** the response is 400 `invalid-input`, and nothing is stored

#### Scenario: Scheme-less base URL

- **WHEN** a user saves base URL `localhost:11434/v1`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Valid raw endpoint is preserved

- **WHEN** a user saves base URL `HTTPS://Example.COM:443/a/../v1` with model and key values that have surrounding spaces
- **THEN** every value is stored exactly as supplied, without trimming or normalization

#### Scenario: Unusable raw base URLs

- **WHEN** a user saves or tests a base URL equal to `'https://x/v1 '`, `' https://x/v1'`, `'https://x/v1\n'`, `'https://x/v1?a=1'` or `'https://x/v1#f'`
- **THEN** the response is 400 `invalid-input`, no configuration changes and no upstream request occurs

#### Scenario: Blank model

- **WHEN** a user saves model `'   '`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Bounds

- **WHEN** a user saves a base URL of 2048 code units, a model of 200 and a key of 1024
- **THEN** the configuration is saved; and with a base URL of 2049, a model of 201 or a key of 1025 code units, the response is 400 `invalid-input` and nothing changes

#### Scenario: Non-http scheme

- **WHEN** a user saves base URL `ftp://llm.example.test/v1`
- **THEN** the response is 400 `invalid-input`

#### Scenario: Missing and empty key are the same

- **WHEN** a user with no stored configuration saves an `openai-compatible` configuration once without the `apiKey` field and once with `apiKey: ""`
- **THEN** both are saved with `hasKey: false`

#### Scenario: Context length bounds

- **WHEN** a user saves `contextTokens` of 1000 and then of 10000000
- **THEN** both are saved and read back unchanged; and with 999 or 10000001, the response is 400 `invalid-input` and nothing changes

#### Scenario: Context length must be an integer

- **WHEN** a user saves `contextTokens` of `128000.5` or `"128000"`
- **THEN** the response is 400 `invalid-input` and nothing changes

#### Scenario: Context length defaults to 500 000

- **WHEN** a user saves a configuration once without `contextTokens` and once with `contextTokens: null`
- **THEN** both read back with `contextTokens: null`, and AI requests served by that configuration use a context length of 500 000 tokens

#### Scenario: Save without a context length clears it

- **WHEN** a user with a stored context length of 128000 saves the same configuration without `contextTokens`
- **THEN** reading it back shows `contextTokens: null`

### Requirement: Settings API

The routes `GET /api/settings/provider`, `PUT /api/settings/provider`, `DELETE /api/settings/provider` and `POST /api/settings/provider/test` SHALL each apply these checks in order, and the first failing check SHALL answer:

1. `PUT`, `DELETE` and `POST`: a content type other than JSON → 415 `unsupported-media-type`.
2. Every route: no valid session, or a Session binding mismatch → 401 `unauthenticated`. The route SHALL verify the session itself.
3. `PUT` and `POST`: a body over 8192 bytes, by `content-length` or by the bytes actually read → 413 `too-large`, before parsing.
4. `PUT` and `POST`: an invalid body → 400 `invalid-input`.

Then:

- `GET` SHALL answer 200 `{ available, settings }`, where `settings` is `null` or `{ protocol, baseUrl, model, hasKey, contextTokens }`, and `contextTokens` is the stored context length or `null` when none is stored.
- `PUT` SHALL save and answer 200 with the GET shape.
- `DELETE` SHALL remove the configuration and answer 204, also when none exists.
- `available` SHALL be `true` only when the server's encryption secret is configured. Without it, `PUT` SHALL answer 503 `settings-unavailable`, while `GET` and `DELETE` SHALL keep working.
- Every route SHALL be described in the published OpenAPI contract.

#### Scenario: Save and read back

- **WHEN** a signed-in user saves a valid configuration and then reads it
- **THEN** both responses carry `available: true` and the saved protocol, base URL, model and context length, with `hasKey` matching whether a key is stored

#### Scenario: Secret not configured

- **WHEN** the encryption secret is unset and a signed-in user saves a valid configuration
- **THEN** the response is 503 `settings-unavailable`, `GET` answers `available: false`, and `DELETE` still answers 204

#### Scenario: Signed out

- **WHEN** a JSON request without a session reaches any of the four routes
- **THEN** the response is 401 `unauthenticated`, and no configuration is read or written

#### Scenario: Content type checked first

- **WHEN** a form-encoded request without a session reaches `PUT`, `DELETE` or `POST /test`
- **THEN** the response is 415 `unsupported-media-type`

#### Scenario: Body cap

- **WHEN** a signed-in user sends a `PUT` body of exactly 8192 bytes that is otherwise invalid, and then one of 8193 bytes
- **THEN** the first answers 400 `invalid-input`, and the second answers 413 `too-large`

#### Scenario: Clear twice

- **WHEN** a user clears the configuration twice
- **THEN** both responses are 204, and `GET` answers `settings: null`

#### Scenario: Context length in the published contract

- **WHEN** the contract tests run
- **THEN** the published OpenAPI document describes `contextTokens` in the `PUT` and `POST /test` request bodies as an optional nullable integer from 1000 to 10000000, and in the settings view as an integer or `null`

### Requirement: Settings page

`/settings` SHALL require a signed-in session and SHALL show:

- which source generation currently uses: `当前使用：平台默认模型` or `当前使用：自定义模型`;
- a form with protocol choices `OpenAI 兼容` and `Anthropic 原生`, `Base URL`, `API Key`, `模型`, `上下文长度（tokens）`, and the actions `测试连接`, `保存` and `清除配置`;
- the hint `本地 Ollama：http://localhost:11434/v1，Key 可留空；需要支持工具调用的模型`.

Further rules:

- The key input SHALL never be filled with a stored key. While the protocol and base URL equal the stored ones and a key is stored, its placeholder SHALL be `已设置，留空保持不变`.
- The `上下文长度（tokens）` input SHALL be optional. Its help text SHALL tell the user to enter the model's real context limit and SHALL state that an empty field means 500 000. The input SHALL show the stored context length, and SHALL be empty when none is stored. An empty input SHALL send no context length; any other value that reads as a finite number SHALL be sent as that JSON number, and the server checks its range. A value that does not read as a finite number SHALL NOT be sent: Test and Save show `填写的内容不符合要求，请检查后重试` and keep the form values.
- Test results SHALL read `连接成功`, `认证失败，请检查 API Key`, `无法连接，请检查 Base URL`, `连接超时（15 秒）` or `请求失败（HTTP <status>）`.
- Save SHALL confirm with `已保存`, and Clear with `已清除，将使用平台默认模型`.
- Failed settings requests SHALL show:
  - 400 or 413: `填写的内容不符合要求，请检查后重试`;
  - `Anthropic 原生` with an empty key that cannot be kept: `Anthropic 原生协议需要填写 API Key`, without sending;
  - 503 `provider-settings-unavailable` from Test: `已保存的 Key 无法使用，请重新填写 API Key`;
  - 401: `登录已过期，请在新标签页重新登录后继续编辑`;
  - 500 or a network failure: `操作失败，请稍后重试`.
    The form values SHALL be kept.
- When `available` is `false`, the page SHALL show `服务器未配置加密密钥，暂时无法使用自定义模型` and SHALL disable every action except Clear.
- The account menu SHALL link to the page as `模型设置`.
- The first-party form SHALL capture `mindsprout_session_binding` once when it mounts and send that exact value in `x-mindsprout-session-binding` on its initial GET and every Test, Save and Clear request. If the cookie is absent, the header SHALL be present with an empty value. A later cookie change SHALL NOT change the mounted form's binding.

#### Scenario: Save, test and clear

- **WHEN** a user fills the form, tests, saves and then clears it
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
- **THEN** the server answers 400, the page shows `填写的内容不符合要求，请检查后重试`, and the form keeps its values

#### Scenario: Unavailable

- **WHEN** the server has no encryption secret
- **THEN** the page shows `服务器未配置加密密钥，暂时无法使用自定义模型`, and only `清除配置` is enabled

#### Scenario: Anthropic endpoint change without a key in the form

- **WHEN** a user with a stored `anthropic` configuration changes the base URL, leaves the key empty and presses Save
- **THEN** the page shows `Anthropic 原生协议需要填写 API Key`, no request is sent, and the form keeps its values

#### Scenario: Invalid raw base URL in the form

- **WHEN** a user presses Test or Save with leading/trailing whitespace, a control character, a query or a fragment in Base URL
- **THEN** the form shows a validation message naming Base URL, sends no request and keeps every entered value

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
