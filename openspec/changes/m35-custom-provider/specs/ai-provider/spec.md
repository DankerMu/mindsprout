## ADDED Requirements

### Requirement: The provider is resolved per user without fallback

Each generation SHALL use exactly one provider, chosen by the first rule that applies:

1. When the platform provider is `mock`, the mock SHALL be used for every user, and no user configuration SHALL be read.
2. When the signed-in user has a provider configuration (`provider-settings`), that configuration SHALL be used. If its key cannot be decrypted, or the encryption secret is unset, generation SHALL report `provider-settings-unavailable` without calling any provider.
3. When a platform provider is configured, it SHALL be used.
4. Otherwise generation SHALL report `ai-unavailable`.

Further rules:

- A failure of a user's configuration SHALL never be retried with, or replaced by, the platform provider.
- A user configuration SHALL be built for one request only, and its plaintext key SHALL NOT outlive that request.
- Both protocols SHALL use the same adapters, caps, turn loop, retry rule and time limit as the platform provider.

#### Scenario: User configuration wins

- **WHEN** the platform provider is `anthropic` and the user has an `openai-compatible` configuration
- **THEN** the generation calls only the user's endpoint with the user's model

#### Scenario: Mock overrides user configuration

- **WHEN** the platform provider is `mock` and the user has a configuration pointing at a real endpoint
- **THEN** the generation uses the mock, and no request reaches the user's endpoint

#### Scenario: No fallback after a user failure

- **WHEN** the user's endpoint answers HTTP 500 to both attempts and a platform provider is configured
- **THEN** the generation ends with `provider-error`, and the platform provider is never called

#### Scenario: Undecryptable key

- **WHEN** the user's stored key fails to decrypt
- **THEN** generation reports `provider-settings-unavailable`, and no provider is called

#### Scenario: Secret removed after saving

- **WHEN** the encryption secret is unset, the platform provider is `anthropic`, and the user has a stored configuration, including a keyless `openai-compatible` one
- **THEN** generation reports `provider-settings-unavailable`, and the platform provider is never called

#### Scenario: Secret unset and nothing stored

- **WHEN** the encryption secret is unset, the platform provider is configured, and the user has no stored configuration
- **THEN** generation uses the platform provider

#### Scenario: No configuration anywhere

- **WHEN** the platform provider is unset and the user has no configuration
- **THEN** generation reports `ai-unavailable`

### Requirement: The OpenAI-compatible key is optional

An OpenAI-compatible provider SHALL work without a key. In that case it SHALL send no `Authorization` header. A Claude-protocol provider SHALL always have a key.

#### Scenario: Keyless local endpoint

- **WHEN** an `openai-compatible` provider without a key generates
- **THEN** its requests carry no `Authorization` header, and the generation otherwise behaves as with a key

## MODIFIED Requirements

### Requirement: One provider is configured from server environment

The server SHALL select at most one platform provider from `AI_PROVIDER` (`anthropic`, `openai-compatible` or `mock`) and its model from `AI_MODEL`. An empty value SHALL count as unset for every AI variable.

- Platform keys and base URLs SHALL exist only in server environment, never in the client bundle, logs or database.
- User-supplied keys follow `provider-settings` and SHALL exist in the database only as ciphertext.
- No model id SHALL be built into the code.
- `PROVIDER_KEY_ENCRYPTION_SECRET`, when set, SHALL be canonical standard base64 of exactly 32 bytes. Otherwise environment loading SHALL fail, naming the variable.

#### Scenario: AI not configured

- **WHEN** `AI_PROVIDER` is unset or empty
- **THEN** environment loading succeeds, and a user without a configuration gets `ai-unavailable` without any provider call

#### Scenario: Example environment loads

- **WHEN** the environment is a verbatim copy of `.env.example`
- **THEN** environment loading succeeds with AI unconfigured and provider settings unavailable

#### Scenario: Partially configured provider fails at load

- **WHEN** `AI_PROVIDER=openai-compatible` is set and `OPENAI_API_KEY`, `OPENAI_BASE_URL` or `AI_MODEL` is missing or empty
- **THEN** environment loading throws an error naming the missing variable

#### Scenario: Claude provider configuration

- **WHEN** `AI_PROVIDER=anthropic` is set with `ANTHROPIC_API_KEY` and `AI_MODEL`
- **THEN** environment loading succeeds, and `ANTHROPIC_BASE_URL` is used only when it is set

#### Scenario: Mock refused in production

- **WHEN** `AI_PROVIDER=mock` and `NODE_ENV=production`
- **THEN** environment loading throws

#### Scenario: Malformed encryption secret

- **WHEN** `PROVIDER_KEY_ENCRYPTION_SECRET` is set to base64 of 16 bytes
- **THEN** environment loading throws an error naming `PROVIDER_KEY_ENCRYPTION_SECRET` and not its value

### Requirement: Generation has a total time limit

A generation SHALL end with error code `timeout` and abort its provider call 120 seconds after it started, if it has not ended earlier. The limit SHALL be the same for platform and user providers.

#### Scenario: Slow provider

- **WHEN** a provider has not finished 120 seconds after the request started
- **THEN** the provider call is aborted, and the generation ends with `timeout`

#### Scenario: Slow but within the limit

- **WHEN** a provider finishes 60 seconds after the request started
- **THEN** the generation ends normally, without `timeout`

### Requirement: Errors never leak provider detail or user input

Errors exposed beyond the server SHALL carry only an error code from `timeout`, `provider-error`, `invalid-output` or `refused`, with a fixed diagnostic message per code. They SHALL never contain provider response bodies, keys, base URLs or the user's topic.

Logs SHALL record each generation's provider source (`platform` or `user`), provider, model, attempt count, op count, duration and outcome. They SHALL NOT contain the topic text, keys or base URLs.

#### Scenario: Provider HTTP error body withheld

- **WHEN** the provider answers an HTTP error whose body contains the key and a request id
- **THEN** the surfaced error is `provider-error` with its fixed message, and no log entry contains the body, the key or the topic

#### Scenario: User configuration logged by source only

- **WHEN** a generation uses a user configuration with base URL `https://llm.example.test/v1`
- **THEN** its log entry carries `source: "user"`, the protocol and the model, and no log entry contains the base URL or the key
