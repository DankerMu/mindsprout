# provider-settings Specification

## Purpose

Let a signed-in user save, test and clear one provider configuration of their own (protocol, base URL, optional API key, model and optional context length). The key is kept only as owner-bound ciphertext under row-level security, is never returned, and is sent only to the endpoint it was saved with, through the settings API, the connection test and the `/settings` page.

## Requirements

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

### Requirement: A stored key is kept only for the same endpoint

On save, a non-empty key SHALL replace the stored key. An empty or absent key SHALL keep the stored key only when the protocol and base URL equal the stored ones. Otherwise the configuration SHALL be saved without a key, or rejected with `invalid-input` when the protocol is `anthropic`.

#### Scenario: Change the model only

- **WHEN** a user with a stored key saves the same protocol and base URL, a new model and an empty key
- **THEN** the new model is saved, and the stored key is still used

#### Scenario: Change the base URL without a key

- **WHEN** a user with a stored `openai-compatible` key saves a different base URL and an empty key
- **THEN** the configuration is saved with `hasKey: false`, and the old key is no longer stored

#### Scenario: Change only the protocol without a key

- **WHEN** a user with a stored `anthropic` key saves the same base URL with protocol `openai-compatible` and an empty key
- **THEN** the configuration is saved with `hasKey: false`

#### Scenario: Anthropic endpoint change without a key

- **WHEN** a user with a stored `anthropic` configuration saves a different base URL and an empty key
- **THEN** the response is 400 `invalid-input`, and the stored configuration, including its key, is unchanged

### Requirement: Keys are stored only as owner-bound ciphertext

A key SHALL be stored only as authenticated ciphertext that decrypts under the server's encryption secret, and only for the user who saved it. No API response, log entry or error SHALL contain a key or any part of one. A stored key SHALL be readable only by the server while it serves a request for that user.

#### Scenario: Ciphertext at rest

- **WHEN** a user saves key `sk-test-123`
- **THEN** the stored row contains no substring of `sk-test-123` of 4 or more characters

#### Scenario: Ciphertext moved to another user

- **WHEN** a stored key's ciphertext is copied into another user's row
- **THEN** using that configuration for the other user fails as unavailable, and the key is not returned

#### Scenario: Key never returned

- **WHEN** a user reads, saves or tests a configuration with a key
- **THEN** no response body contains the key, and the configuration reports only `hasKey: true`

### Requirement: Configurations are isolated per user by row-level security

The provider configuration table SHALL enforce row-level security. Under the application role, a session SHALL read and write only the row whose owner is the signed-in user. With no user identity set, it SHALL see no rows and write none. Deleting a user SHALL delete that user's configuration.

#### Scenario: Another user's row is invisible

- **WHEN** user A has a configuration and the application role reads configurations as user B
- **THEN** no row is returned, and an update or delete as user B affects no row

#### Scenario: No identity

- **WHEN** the application role queries the table without setting a user identity
- **THEN** no row is visible, and an insert is refused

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

### Requirement: Test connection sends one minimal request

`POST /api/settings/provider/test` SHALL take the same body as `PUT` and SHALL pass the checks of the Settings API. Outside the mock short circuit, it SHALL apply the same key rule against the stored configuration, without saving anything. After those checks, the first matching rule SHALL decide:

1. When the platform provider is the mock, it SHALL answer `{ "result": "ok" }` with no network request and no decryption.
2. Without the encryption secret, it SHALL answer 503 `settings-unavailable`.
3. When the key rule selects a stored key that cannot be decrypted, it SHALL answer 503 `provider-settings-unavailable`.
4. Otherwise it SHALL send exactly one minimal chat request to the given endpoint and model through the protocol's client, with a 1-token output limit and no retry, and SHALL answer 200 with one result:

| result        | when                                                                     |
| ------------- | ------------------------------------------------------------------------ |
| `ok`          | the endpoint answered successfully                                       |
| `auth-failed` | the endpoint answered HTTP 401 or 403                                    |
| `http-error`  | the endpoint answered another HTTP error; the response includes `status` |
| `unreachable` | no HTTP answer: connection, DNS or TLS failure, or another client error  |
| `timeout`     | no answer within 15 seconds; the request is aborted                      |

The response and logs SHALL NOT contain the endpoint's response body, error messages, the key or the base URL.

#### Scenario: Wrong key

- **WHEN** the endpoint answers 401 with a body containing a request id
- **THEN** the response is `{ "result": "auth-failed" }`, and neither the response nor any log contains the body

#### Scenario: Endpoint rejects the request

- **WHEN** the endpoint answers 404
- **THEN** the response is `{ "result": "http-error", "status": 404 }`

#### Scenario: Nothing listening

- **WHEN** the base URL points at a closed port
- **THEN** the response is `{ "result": "unreachable" }`

#### Scenario: Slow endpoint

- **WHEN** the endpoint does not answer within 15 seconds
- **THEN** the request is aborted, and the response is `{ "result": "timeout" }`

#### Scenario: Mock platform

- **WHEN** the platform provider is the mock and a user tests any valid configuration, with or without the encryption secret
- **THEN** the response is `{ "result": "ok" }`; the stored configuration is not read, the key rule is not applied, nothing is decrypted and no outbound request is made

#### Scenario: Stored key cannot be decrypted

- **WHEN** the platform is not the mock, and a user tests their stored protocol and base URL with an empty key while the stored key fails to decrypt
- **THEN** the response is 503 `provider-settings-unavailable`, and no outbound request is made

#### Scenario: Test uses the stored key only for the same endpoint

- **WHEN** a user with a stored key tests a different base URL with an empty key
- **THEN** the probe request carries no key

#### Scenario: Test never returns the key

- **WHEN** a user tests a configuration with a key
- **THEN** the response body contains only `result` and possibly `status`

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

### Requirement: Base URL rejection message states the whole rule

When the settings form rejects a Base URL before Test or Save, it SHALL show `Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment` for every rejection cause: a missing or non-http(s) scheme, a value that is not a parseable URL, more than 2048 code units, leading or trailing whitespace, a control character, a query or a fragment. It SHALL send no request and keep every entered value.

#### Scenario: Scheme-less, unparseable or over-long Base URL

- **WHEN** a user presses Test or Save with Base URL `localhost:11434/v1`, with `http://localhost:99999/v1`, or with an `https://` URL of 2049 code units
- **THEN** the form shows `Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment`, sends no Test or Save request, and keeps every entered value
