# Design

## Context

See `proposal.md` (Why). These facts about the current code determine the approach (checked 2026-12-03):

- **Composition.** `src/app/server/ai-services.ts` is the only module that imports adapters. It builds a single cached `AiService` from `loadEnv(process.env)`: `anthropic`, `openai-compatible` or `mock`, or `undefined` when nothing is configured. `generate(provider, request, { providerId, model, log, timeoutMs? })` defaults the time limit to `DEFAULT_TIMEOUT_MS = 30_000` (`src/contexts/ai/application/generate.ts:23`). The route never passes `timeoutMs`.
- **Adapters.**
  - `createAnthropicProvider` requires `apiKey`; `baseURL` is optional. It sends the key only as `x-api-key`.
  - `createOpenAICompatibleProvider` requires both `apiKey` and `baseURL`.
  - Both use `maxRetries: 0` and an injectable `fetch`.
- **Account persistence.**
  - `PostgresMapStore.forUser(userId)` wraps each operation in `sql.begin` and first runs `set_config('app.user_id', …, true)` (`map-store.ts:19-48`).
  - Migration `0001` shows the pattern for RLS and grants: `enable` + `force row level security`, an owner policy on `nullif(current_setting('app.user_id', true), '')::uuid`, and explicit grants to `mindsprout_app`.
  - `pnpm db:migrate` runs each file and its `schema_migrations` insert in one transaction.
- **Cryptography.** `src/` has no symmetric encryption. `node:crypto` is used only for scrypt and tokens (`account/infrastructure/crypto.ts`).
- **Environment.** `.env.example:35` already lists `PROVIDER_KEY_ENCRYPTION_SECRET=` (empty). `src/shared/env.ts` does not know it. `EnvConfigError` names fields, never values (decision 0042).
- **Generate route order:** `requireJson` → `requireUser` → body schema → `aiServiceFor(user.id)` (503 `ai-unavailable` or `provider-settings-unavailable`) → SSE with source-tagged error events.
- **Client.**
  - `http-generate-source.ts` maps 401 → `unauthenticated`, 503 → `ai-unavailable`, and any other non-200 → `provider-error`. It parses the code of an error frame against a fixed enum.
  - Notices live in `editor-store/generation-notice.ts`. `ai-unavailable` sets a form flag that shows `AI 未配置`.
- **UI.**
  - `/admin` is a server page with `<Link href="/">返回导图列表</Link>`, `<SessionMenu/>` and a client component, styled by `list-page.module.css`.
  - `SessionMenu.tsx:61` holds the admin link.
- **Verification servers.**
  - `scripts/dev-bg.sh:44` exports `AI_PROVIDER=mock` and uses the developer database.
  - `scripts/e2e-server.mjs` uses its own database on port 3100 and sets `AI_PROVIDER=mock` unless `E2E_AI_LIVE=1`, which CI refuses.
- **Logging.** `REDACT_PATHS` already censors `*.apiKey`.

## Goals / Non-Goals

**Goals:**

- A signed-in user can save, test and clear one provider configuration. Every generation of that user then uses it.
- Keys are only ever ciphertext at rest, bound to their owner, and never returned or logged.
- The mock-only guarantee of verification servers holds with user configurations present.
- One owner-run live acceptance proves that a user configuration drives a real generation.

**Non-Goals:**

Each item is out of scope; its revival trigger is in parentheses.

- JSON-mode channel, capability flags and capability router (a model a real user needs cannot call tools).
- `Provider.listModels()` and a model picker (a requirement for more than one model per user).
- Per-task models (M4 Grow exists and a task needs a different model).
- SSRF protection for user base URLs, such as blocking private and metadata addresses. This is a **hard prerequisite of the first deployment**, recorded in CONTEXT.
- Rotating the encryption secret or re-encrypting stored keys (a rotation need, or the first deployment).
- Fallback from a failing user configuration to the platform provider (rejected by the owner).
- Quota and the question of whether user keys count against it (M4).
- Live tests of Claude models or Ollama (owner decision; Ollama is documented as compatible but not live-tested). The M3 platform live scenario that required a Claude model is deleted.
- Connecting a deployed MindSprout to a user's local Ollama: decided **not supported** (owner, 2026-12-03). It works only when MindSprout itself is self-hosted on that machine. Recorded in 0044 and removed from TECH §10.
- Admin visibility of or control over other users' provider settings.
- Changing the other generation caps (nodes, turns, tokens, attempts).

## Decisions

### D1. Ownership and the composition-root bridge

- **account owns provider settings.**
  - `domain/provider-settings.ts`: the `ProviderSettings` entity, the `ProviderProtocol` union, validation errors, and the ports `ProviderSettingsRepository` and `SecretCipher`.
  - `application/provider-settings.ts`: the use cases `getProviderSettings`, `saveProviderSettings`, `clearProviderSettings`, `resolveProviderCredentials` (generation) and `resolveTestConfig` (connection test).
  - `infrastructure/provider-settings-store.ts`: `PostgresProviderSettingsStore.forUser(userId)`, using the RLS pattern of `map-store.ts`.
  - `infrastructure/secret-cipher.ts`: `AesGcmSecretCipher`.
- **ai stays independent of account.**
  - `src/app/server/` is the composition root. It reads credentials through `account-services.ts` and hands a plain `ProviderConfig` (`{ protocol, baseURL, apiKey?, model }`) to the ai factory.
  - No `ai/acl/account.ts` is added. The CONTEXT ai row changes from "reads credentials through an account port" to "receives a resolved provider configuration from the composition root".
  - Alternative rejected: an ai→account ACL. It would add a cross-context port whose only caller is the composition root, which already sees both contexts.
- **One factory for both sources.** `providerFromConfig(config)` builds the adapter. It is used for both the env-derived platform configuration and the user configuration, so `anthropicService` and `openAICompatibleService` collapse into it.
- **Slice 1.7 contract.** The lazy account resource singleton owns one application-role SQL pool, one `PostgresProviderSettingsStore` and at most one cipher decoded with the shared canonical-Base64 helper after `loadEnv` validation. `providerSettingsForUser(userId)` binds the same user id to `store.forUser(userId)` and every encrypt/decrypt call, returns `available: cipher !== undefined`, and exposes bound `get`, `save`, `clear`, `resolveProviderCredentials` and `resolveTestConfig` functions without caching repository rows or plaintext. Composed `save(input)` has the explicit result type `Promise<ProviderSettingsView | 'unavailable'>`; a consumer can discriminate the literal and then access `hasKey` without casts. With no cipher, get/clear still call the store and both resolvers retain their existing behavior. Composed save awaits the existing `resolveTestConfig(userId, input, { settings, cipher: undefined })` solely for complete non-mutating D4 validation/key selection, discards its result and returns `'unavailable'` without `store.save`, decryption or encryption. Thus no-row and changed-endpoint keyless Anthropic inputs remain invalid-input, valid same-endpoint stored-key Anthropic and other valid inputs are unavailable, and the PUT route preserves invalid-input → settings-unavailable precedence. With a cipher, save delegates directly to `saveProviderSettings`. Tests use the real application use cases with per-user repository/cipher fakes; no second key-selection or validation implementation lives in the composition root.

### D2. Storage: migration `0002_user_providers.sql`

- **Table:**

  ```sql
  user_providers(
    user_id       uuid primary key references users on delete cascade,
    protocol      text not null check (protocol in ('anthropic','openai-compatible')),
    base_url      text not null,
    encrypted_key text,
    model         text not null,
    updated_at    timestamptz not null default now(),
    check (protocol <> 'anthropic' or encrypted_key is not null)
  )
  ```

- **RLS:** `enable` and `force row level security`. Policy `user_providers_owner` uses USING and WITH CHECK `user_id = nullif(current_setting('app.user_id', true), '')::uuid`.
- **Grants:** `select, insert, update, delete` to `mindsprout_app`.
- **Store:** every store operation runs in a transaction that sets `app.user_id` first, like `PostgresMapStore`. `save` and `clear` first acquire the same namespaced per-user `pg_advisory_xact_lock`, derived from the bound user id and shared across store instances, before reading or deleting; this serializes them even when no provider row exists. `save` then accepts the application-owned synchronous mutation, reads the current row `FOR UPDATE`, invokes the mutation once, upserts (`on conflict (user_id) do update`) and returns the actual saved record. `clear` deletes the row and is idempotent. The advisory lock plus row lock prevents any pre-mutation snapshot from resurrecting an endpoint-dropped, cleared or replaced key; an advisory-hash collision can only serialize unrelated users, not weaken isolation.
- **Slice 1.6 test seams.** The advisory key is the namespaced string `user_providers:<userId>` hashed by Postgres, so every store instance shares one lock domain and collisions only serialize unrelated users. A paired mocked-SQL unit suite proves get has identity→select, save has identity→advisory-lock→select-for-update→one synchronous mutation→upsert/actual record, clear has identity→advisory-lock→delete, and mutation/query/transaction failures propagate without a later write. Real integration uses independent application-role connections and deterministic SQL gates (released in finally, no sleeps) to force endpoint-drop, clear, replacement and empty-start orderings while asserting valid serial outcomes and no stale ciphertext. Owner connections only create users/inspect ciphertext; all store behavior runs as `mindsprout_app`.
- **Alternative rejected:** a `users` column set. A separate table keeps `users` free of RLS changes and lets RLS hold the secret-bearing row.
- **Slice 1.3 governing invariant:** forced RLS restricts every application-role `user_providers` read/write to the transaction-local `app.user_id`; a missing, empty or different identity cannot read or mutate another user's row.
- **Sibling surfaces:** migration 0001's users/maps/sessions schema and grants; the `schema_migrations` runner; existing integration tests, especially `accounts-schema.test.ts`; TECH §3 and decision 0023; task 1.6's transactional `forUser` store.

### D3. Key encryption

- **Cipher:** AES-256-GCM, with a fresh 12-byte IV per encryption and a 16-byte tag. The additional authenticated data is the UTF-8 user id, so a ciphertext copied to another user's row fails to decrypt.
- **Stored form:** `aes-256-gcm$<ivB64>$<tagB64>$<ciphertextB64>`, using canonical padded standard base64, the same convention as the scrypt string.
- **The secret:** `PROVIDER_KEY_ENCRYPTION_SECRET` is canonical standard base64 of exactly 32 bytes.
  - `env.ts` validates it with the empty-as-unset rule. A malformed value is an `EnvConfigError` naming the field.
  - When it is unset the feature is _unavailable_ (D5): settings cannot be saved or tested.
  - With no secret, a user with no stored row generates with the platform provider as in M3. A user with a stored row gets `provider-settings-unavailable` (D7) and no fallback.
- **Failures:**
  - Decryption fails closed with a fixed `SecretCipherError` that has no cause and no message detail. The causes are a wrong secret, a tampered value, a wrong user or a malformed string.
  - Plaintext keys exist only inside `resolveProviderCredentials` and the probe for one request.
- **Alternative rejected:** `pgcrypto`. It would put the secret into SQL statements, where logs and query text could hold it.

### D4. Validation and the save rule

- **Input:** exactly `{ protocol, baseUrl, model, apiKey? }`. Unknown fields are rejected.
  - `protocol` ∈ `anthropic | openai-compatible`.
  - `baseUrl` is an `http:` or `https:` URL of at most 2048 code units. It goes through the same `z.url({ protocol: /^https?$/ })` rule as `env.ts`, moved into `src/shared` so both use it.
  - `model` is 1–200 code units and not blank.
  - `apiKey` is a string of 0–1024 code units; empty means "none given".
  - No value is trimmed or normalised.
- **Save rule** (owner-ratified 2026-12-03, recorded in 0044):
  1. A non-empty `apiKey` replaces the stored key.
  2. If `apiKey` is empty or absent, the stored key is kept **only if `protocol` and `baseUrl` both equal the stored values**. Otherwise the configuration is saved with no key, so a key is never sent to a host the user did not pair it with.
  3. After applying the rule, `anthropic` without a key is `invalid-input`.
- **Test request:** `resolveTestConfig(userId, input)` applies the same rule against the stored row and returns a plaintext config for one probe, or `unavailable` when a stored key is needed but cannot be decrypted. Nothing is saved. The rule therefore lives once in `account/application`.
- **Slice 1.4 contract.** Validate the exact untrimmed input before any mutation, using the shared HTTP-base-URL schema and `AccountError('invalid-input')`. Keep the endpoint/key selection rule in one application-internal function that 1.5 can reuse; a non-empty key encrypts afresh, a blank key can select only the same protocol+baseUrl stored ciphertext, and selection/encryption/final Anthropic validation execute inside the repository's atomic save mutation rather than after a separate get. Repository records may contain ciphertext inside account, but every public use-case view is only protocol/baseUrl/model/hasKey or null and errors never carry key material. Sibling surfaces are the existing SecretCipher port, AccountError, shared URL rule and downstream 1.5–1.7 consumers; unit seams are domain validation plus the three use cases over in-memory fakes. Credential resolution, Postgres, composition and HTTP remain non-goals; review focuses on strictness, untouched-on-reject state, key ownership and single-rule reuse.

- **Slice 1.4 raw-endpoint follow-up (#434).** Add one account-domain predicate for the complete raw base-URL rule and reuse it in both the Zod schema and ProviderSettingsForm. Reject leading/trailing whitespace (`value.trim() !== value`), any Unicode control character, every literal `?` and `#`, then retain the existing length and shared HTTP URL checks. Do not alter `httpBaseUrlSchema` or environment-variable validation. The raw value is never trimmed or normalized; legal uppercase hosts, explicit default ports and dot segments survive unchanged. PUT validates through the existing account save path before repository mutation; POST /test parses before composition/probe. Form Test/Save rejects locally with a Base-URL-specific alert and zero request. Owner-approved browser boundary (2026-12-06): single-line inputs strip CR/LF before React, so form tests cover the other five representable rejected classes; raw newline remains covered at domain/application/PUT/POST without a fabricated state or paste interceptor. Route/domain tests cover every rejected class and no store/probe work; OpenAPI descriptions/snapshot and a patch changeset ship together. Anthropic `/v1` guidance is not part of this fix.
- **Slice 1.5 contract.** Reuse `ProviderSettingsInput` for one-request plaintext configs and the existing `selectProviderKey`; results are the literal `'none'`/`'unavailable'` or a config with `apiKey` present only when selected. Generation resolution returns none only for no row, returns unavailable for any row without a cipher (keyless included), and decrypts a stored key on every call without caching. Test resolution performs no save and decrypts only a selected same-protocol+raw-baseUrl ciphertext with the requested user id. With an empty/absent key a changed endpoint selects none; a new non-empty key is returned verbatim without decrypting the old one. Unknown fields are invalid-input before decryption, and valid Anthropic input selecting no key is invalid-input without saving. Missing cipher or `SecretCipherError` is unavailable only when a stored key is needed; unexpected cipher/repository errors propagate unchanged. No resolver logs supplied/decrypted keys, ciphertext or raw base URLs. Store/composition/provider/route mapping remain non-goals.

### D5. Settings API

Checks run in this order, the first failing one answering:

1. Non-GET routes (`PUT`, `DELETE`, `POST`) require `requireJson`: 415 `unsupported-media-type`. This follows the generate route and the existing maps `DELETE`.
2. Every route requires `requireUser`: 401 `unauthenticated`, including a Session binding mismatch.
3. Bodies of `PUT` and `POST` are read through the bounded reader of issue #369, with a cap of **8192 bytes**. The `content-length` header is checked first, then the streamed byte count. An oversized body returns 413 `too-large`. The largest valid body (2048 + 1024 + 200 code units of BMP text plus JSON) is far below the cap.
4. Validation (D4): 400 `invalid-input`.
5. Route-specific availability, as in the table.

| Route                              | Success                                                                                       | Errors                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /api/settings/provider`       | 200 `{ available, settings }`; `settings` is `null` or `{ protocol, baseUrl, model, hasKey }` | 401, 500                                                                                 |
| `PUT /api/settings/provider`       | 200 with the GET shape                                                                        | 400 `invalid-input`, 401, 413, 415, 503 `settings-unavailable`, 500                      |
| `DELETE /api/settings/provider`    | 204                                                                                           | 401, 415, 500                                                                            |
| `POST /api/settings/provider/test` | 200 `{ result }`, or `{ result: 'http-error', status }`                                       | 400, 401, 413, 415, 503 `settings-unavailable`, 503 `provider-settings-unavailable`, 500 |

- **Availability:** `available` is `true` only when the encryption secret is set. `PUT` answers 503 `settings-unavailable` when it is not.
- **Test route precedence, after step 4:**
  1. When the platform is `mock`, the route answers `ok` with no network request and no decryption.
  2. Otherwise, without the secret, it answers 503 `settings-unavailable`.
  3. Otherwise, when `resolveTestConfig` returns `unavailable` (a blank key that pairs with a stored key that cannot be decrypted), it answers 503 `provider-settings-unavailable`.
  4. Otherwise it probes.
- **Without the secret:** `GET` and `DELETE` still work, so a user can see and clear a configuration whose key can no longer be decrypted.
- **No key material in responses:** a response never contains key material, and `hasKey` is the only key-related field.
- **Contract:** every route is registered in `schemas/openapi.yaml` and `constraints.yaml` `key_api_routes`. `smoke/api.hurl` covers 401 for each route (sent as JSON) and 415 for `PUT`, `DELETE` and `POST` (sent without a session; 415 comes first).
- **Why smoke covers only those cases:** smoke runs against `dev:bg`, which uses the developer database and the developer's `.env` secret. A full save would write to the developer's data, and the result would depend on whether the secret is set. The full flow is proven by e2e (D9) and integration tests.
- **Slice 3.1 route contract.** `src/app/api/settings/provider/route.ts` exports real Web Request/Response handlers. GET awaits `requireUser`, returns a denial unchanged, otherwise calls `providerSettingsForUser(user.id)` and serializes exactly `{ available, settings: await get() }`; it performs no media/body/cipher/resolver work. DELETE calls `requireJson` before `requireUser`, then invokes only `clear()` on that user's composition and returns an empty 204 even with no row or secret. Neither handler reads a request body or adds a key-related field beyond the view's hasKey. Unexpected session/composition/get/clear failures use `logFailure` with `settings.provider.get.failed` or `settings.provider.delete.failed` and fixed 500 `{ error: 'internal' }`; expected 401/415 responses pass through without failure logging. Unit tests exercise real handlers with only account composition/session collaborators mocked, covering both secret states, null/keyed views, exact key-free serialization, binding/session denial, DELETE 415-before-auth, clear-twice idempotence and each safe 500 path. OpenAPI adds GET 200/401/500 and DELETE 204/401/415/500 with a closed response schema; its byte snapshot changes identically. Signed-out smoke covers GET/DELETE JSON 401 and DELETE form 415 before any registration, while constraints registers `/api/settings/provider` and TECH §8 documents session/no-secret/no-key behavior. Contract, real dev smoke and guardrails are required evidence; PUT/test/save/body-cap behavior is untouched.

- **Slice 3.2 save-route contract.** PUT uses a module-local 8192-byte cap with the shared `readBoundedBody` default `invalid-input`, after `requireJson` and `requireUser` and before JSON parsing or `providerSettingsForUser`. Declared/actual overflow returns 413 before composition; malformed UTF-8/JSON returns 400; raw parsed input then goes only to that user's `save()`, preserving D4 validation before the unavailable result. `unavailable` maps to 503 `settings-unavailable`; success serializes exactly `{ available, settings }` from the same composition/view as GET with no key material. Other `AccountError('invalid-input')` failures map to 400, while unexpected session/composition/save failures use `settings.provider.put.failed` and fixed 500 internal. Unit tests cover save/read-back, no-secret valid versus invalid input, complete 415→401→413→400→503 precedence, both 8192/8193 transport forms, exact safe response/no key and safe 500s. OpenAPI adds a closed ProviderSettingsInput plus all seven statuses and matching snapshot; signed-out smoke adds PUT 401/415, the existing `/api/settings/provider` key-route entry is reused without duplication, TECH §8 and a new patch changeset document save behavior. Contract, guardrails and real smoke are required; POST/test and reader/application internals remain untouched.

- **Slice 3.3 connection-test route contract.** `src/app/api/settings/provider/test/route.ts` reuses `requireJson`, `requireUser`, the shared bounded reader at 8192 bytes, and the canonical `parseProviderSettingsInput`; media/session/declared-or-streamed overflow/malformed-or-invalid input therefore precede every account or probe operation with 415/401/413/400. Under `AI_PROVIDER=mock`, it does not call `providerSettingsForUser` or touch its store/cipher: it passes the parsed config and `request.signal` to the real `connectionCheckFor`, whose mock override returns the real no-network mock probe with or without the encryption secret. Otherwise it calls that user's `resolveTestConfig` before interpreting availability, preserving input and Anthropic key-rule validation; `available: false` then maps to 503 `settings-unavailable` before a resolver `unavailable` maps to 503 `provider-settings-unavailable`. A resolved config is translated once (`baseUrl` to `baseURL`, optional key preserved) to exactly one `connectionCheckFor` invocation/check with no save. Every 200 response is the fixed `ConnectionResult` only. After a check, `logger.info` records exactly `event: settings.provider.test`, `protocol`, `result`, and optional `status`; no key, base URL, endpoint body, error message or cause is logged. Unexpected session/body-read/env/composition/resolver/factory/check failures use `logFailure('settings.provider.test.failed', error)` and fixed 500 internal. Unit tests partially wrap rather than replace the real factory for the two mock-secret cases, fake checks for the four result classes, and prove same-endpoint stored-key use, changed-endpoint key omission, decrypt failure, no-secret precedence, key/log/response hygiene, the exact declared/streamed matrix (8192 bytes proceeds to ordinary validation and otherwise-invalid input returns 400; 8193 returns 413 before composition/resolution/probe work), signed-out/binding and media-first precedence, schema-invalid versus resolver-only Anthropic no-secret validation, no provider work before validation, and no mutation. Unexpected-failure tests cover session, body-read, env, composition, resolver, factory and check sources with exact 500 `{"error":"internal"}`, allow-listed `settings.provider.test.failed` diagnostics, and no key/base-URL/endpoint-body/error-message/cause disclosure. OpenAPI reuses the closed settings input, publishes a closed connection-result union and 200/400/401/413/415/both-503/500, matching snapshot and signed-out POST 401/415 smoke; constraints gains the new route, TECH and a patch changeset document it. Probe/key-rule internals and GET/PUT/DELETE remain unchanged.

### D6. Connection probe

- **Port.** In `ai/application/provider.ts`:

  ```ts
  type ConnectionCheck = (signal: AbortSignal) => Promise<ConnectionResult>;
  ```

  `ConnectionResult` is `{ result: 'ok' | 'auth-failed' | 'unreachable' | 'timeout' } | { result: 'http-error'; status: number }`.

- **Adapters.** Each adapter module exports a probe built on the same client construction it uses for generation, so the probe tests what generation will use.
  - **anthropic:** one non-streaming `messages.create` with `max_tokens: 1`, one user message `ping`, `maxRetries: 0`. It sends no tools, no `fallbacks`, no `effort`, and does not use the beta endpoint.
  - **openai-compatible:** one `generateText` with `maxOutputTokens: 1`, prompt `ping` and `maxRetries: 0`, with telemetry off. Installed AI SDK 7 has no `GenerateTextOptions.onError`; no unsupported callback or cast is added, and console/telemetry spies prove hygiene.
  - **mock:** resolves `ok` without any network request.
- **Slice 2.3 governing invariant:** one non-streaming Claude `messages.create` uses the same client/key handling as generation but only `model`, `max_tokens: 1` and one `ping` user message; no beta/generation options or retry. Every outcome is a fixed `ConnectionResult`, and the 15 s timer aborts the in-flight request without exposing response detail.
- **Sibling surfaces:** the shared Anthropic client construction and existing generation tests; application `ConnectionCheck`/`ConnectionResult`; shared injected transport; task 2.4's other protocol/mock probes; task 2.6's factory; task 3.3's route/log boundary.
- **Seam under test:** invoke the exported Claude `ConnectionCheck` through the real SDK with injected fetch and fake timers.
- **Required evidence:** exact request body and x-api-key-only placement; 200 → `ok`; 401/403 → `auth-failed`; 404/500 → `http-error` with status; rejection → `unreachable`; no abort at 14999 ms, then abort and `timeout` at 15000 ms; no result contains fixture body text.
- **Slice 2.4 contract.** OpenAI-compatible generation and probing share one module-local chat-model factory with the same optional-key forwarding. Each probe invocation constructs its model with an invocation-local transport/status wrapper (never shared mutable status), then calls `generateText` once with `prompt: 'ping'`, `maxOutputTokens: 1`, `maxRetries: 0`, `telemetry: { isEnabled: false }` and the deadline/caller abort signal. No `onError` or cast is passed. The wrapper forces `redirect: 'manual'` for both injected and default global transport without changing generation behavior. The keyed request carries only `Authorization: Bearer <key>`; keyless requests omit that header. Mock probing returns `ok` without constructing or calling transport, including no global fetch.
- **Slice 2.4 outcome precedence.** A fulfilled `generateText` maps its invocation-captured HTTP status: schema-valid, nonempty-`choices` 200 → `ok` and 201 → `http-error: 201`. A rejected `APICallError` with a defined status other than 200 maps through the same status mapper even when its error body is malformed; a rejected error with status 200 (including malformed successful JSON) or any non-HTTP/non-API error is `unreachable`. Thus malformed 401/403 remain `auth-failed` and malformed 200 can never become `ok`. Cover 201, 307/308, 401, 403, 404 and 500 with keyed/keyless cases, plus fetch rejection and already-cancelled input with zero requests.
- **Slice 2.4 response-byte bound.** Each probe response is capped at 64 KiB before SDK buffering. A larger `Content-Length` rejects early with body cancellation; chunked/unknown-length bodies are counted as bytes stream and are cancelled on overflow or probe abort. Invocation-local status/oversize state preserves the result contract instead of surfacing a cap error: 200 → `unreachable`, every non-200 status → the shared HTTP mapper. Small cap+1 fixtures prove chunked success/error and early Content-Length paths, one request, no detail/log/telemetry/timer/listener leaks. This is probe-local; generation and Anthropic are unchanged.
- **Slice 2.4 redirect, timing and hygiene evidence.** For both 307 and 308, observe `init.redirect === 'manual'` at the SDK-reaching transport, exactly one request and no destination invocation/key sentinel; exercise both injected transport and the default-probe path with stubbed global fetch, never real network. A focused generation assertion proves its transport is not switched to manual redirect. The fixed 15-second race covers abort-honoring and abort-ignoring stalled bodies; caller cancellation returns `unreachable` and aborts the in-flight request. Every path discards body/message/cause/location detail, emits no SDK console/telemetry event and clears timer/listener state. Existing keyed/keyless OpenAI generation and mock suites stay green.
- **Slice 2.4 canonicality and boundary.** Move the existing HTTP status mapper unchanged to neutral `providers/connection-result.ts` with a paired focused test; Anthropic makes only the mechanical import/removal change and its existing connection/generation suites must stay green. This is a written PR-boundary expansion to one Claude import plus the shared helper, required by the single-implementation rule; no Claude behavior or generic timeout refactor is included.
- **Slice 2.4 seams under test:** invoke the exported OpenAI and mock `ConnectionCheck` factories through the real SDK/injected transport and fake timers in focused `*-connection.test.ts` files; assert exact request fields, keyed/keyless headers, one request/no retry, every fixed result shape and no global transport for mock.
- **Mapping:**
  - HTTP 401 or 403 → `auth-failed`.
  - Any other HTTP status → `http-error` with that status.
  - A connection, DNS or TLS failure, or a non-HTTP SDK error → `unreachable`.
  - The 15 s limit (fixed in code), when it fires before an answer → `timeout`.
  - There is no retry. Response bodies, messages and causes are discarded, and the log records only `{ event: 'settings.provider.test', protocol, result, status? }`.
- **Mock override.** Under `AI_PROVIDER=mock` (D7) the test route uses the mock probe, so no network is touched.
- **Slice 2.6 composition contract.** `connectionCheckFor(config: ProviderConfig): ConnectionCheck` reads the platform first. Under `AI_PROVIDER=mock` it returns `createMockConnectionCheck()` without validating the supplied config or constructing either vendor probe. Otherwise protocol alone selects the probe, even when it differs from the platform: Anthropic receives its required key plus model/optional baseURL, and OpenAI-compatible receives its required baseURL plus model/optional key. Missing Anthropic apiKey throws synchronously with an error naming ANTHROPIC_API_KEY, and missing OpenAI-compatible baseURL throws synchronously naming OPENAI_BASE_URL, before either vendor probe factory is called; the same incomplete configs under mock still return the mock sentinel without validation. Selection constructs no generation provider, reads no account state, logs nothing and performs no network request on success or failure; the existing probe factories retain all transport, secret and deadline behavior. Paired composition tests use probe-factory sentinels to prove mock short-circuit, exact per-protocol options, optional-field omission and no cross-factory calls; existing composition/probe suites and touched-file coverage stay green.

### D7. Provider resolution, mock override, no fallback

`aiServiceFor(userId)` in `ai-services.ts` returns one of three results:

- `{ kind: 'service', service, source }`;
- `{ kind: 'ai-unavailable' }`;
- `{ kind: 'provider-settings-unavailable' }`. This is the same string as the wire code, so it is never confused with the settings routes' `settings-unavailable`.

It checks, in order:

1. **Platform is `mock`:** return the cached mock service with `source: 'platform'`. No user configuration is read. This one rule keeps `dev:bg`, smoke, default e2e and CI mock-only. `mock` is already refused in production.
2. **User configuration exists:** `resolveProviderCredentials(userId)` returns `{ protocol, baseUrl, model, apiKey? }`, `none`, or `unavailable`.
   - `unavailable` means a row exists but the secret is unset (also for a keyless row) or the key fails to decrypt. It yields `provider-settings-unavailable` and never falls back.
   - Otherwise a fresh service is built for this request with `source: 'user'`. It is never cached across requests, so the plaintext key lives only for the request.
3. **Platform configured:** return the cached platform service with `source: 'platform'`.
4. **Otherwise:** return `ai-unavailable`.

- **Slice 2.5 composition contract.** `aiServiceFor` first parses env without constructing any platform adapter. The mock branch returns a mock-specific cached singleton before any account interaction, without consulting the platform/undefined cache. Every non-mock call resolves the user first; a valid user config creates a fresh service and never invokes the platform factory, `unavailable` returns without invoking it, and only `none` permits the private cached platform/undefined lookup whose legacy env mapping, cache and invalid-env behavior are preserved by slice 3.4. `providerFromConfig(config, source = 'platform')` is the single vendor factory for env and user inputs, translating user `baseUrl` to adapter `baseURL`, preserving optional OpenAI keys and fail-loud required-field checks without values. The ai context never imports account; the app composition root performs the structural translation. User services/config/plaintext are never cached; only the source='user' call enables user-endpoint transport isolation, so platform behavior is unchanged.
- **Slice 2.5 user-endpoint transport isolation.** A neutral `providers/user-transport.ts` wraps generation/probe fetch for user-selected endpoints. It sets `redirect: 'manual'` (no second-origin key/topic forwarding) and the publicly supported `opentelemetry.ignore: true` (no URL-bearing automatic fetch span), then applies per-response bounds before SDK consumption: 8 MiB for each 2xx generation response and 64 KiB for every non-2xx generation or probe response, all while preserving incremental streaming below the limit. Declared oversize rejects before SDK consumption; streamed oversize and abort cancel the source. Generation surfaces the existing fixed provider error without platform fallback; probes preserve invocation-local status/oversize mapping (200 unreachable, non-200 shared status). Anthropic passes user `defaultHeaders` as an entry array, making the SDK merge parsed ambient entries first and this separate header source second. Within the array every ambient custom-header name is a null suppression first, then pinned user x-api-key, authorization and the normal SDK anthropic-version values come last, so no mixed-case alias can delete or replace them. Platform requests retain their configured headers, redirect behavior, tracing and response handling. Real-SDK generation/probe tests cover the exact x-api-key + X-Api-Key collision, anthropic-version and unrelated duplicate aliases, exact user key/normal SDK version, both vendors, actual `FetchInstrumentation` URL-span suppression with an in-memory tracer, cap+1 declared/streamed cancellation, fixed errors/no fallback, and platform compatibility. Warm-cache tests cover Anthropic/undefined → mock without module reload, repeated mock identity and zero account/paid-provider calls.
- **Slice 2.5 successful-stream bound follow-up (#437, decision 0046).** Select the byte limit per response rather than changing the shared probe constant: 8 * 1024 * 1024 for `mode: 'errors'` with `response.ok`, otherwise 64 * 1024. Remove the successful-generation early return, then reuse the same declared-length and TransformStream accounting/cancellation path for both. Exactly 8 MiB is accepted; cap+1 throws `onOverflow` before enqueueing the offending chunk and cancels the original body. Transport tests prove declared oversize without pull, streamed oversize, exact/normal limits and first-chunk delivery without end-of-body. Both real-SDK adapter suites replace their old successful-unbounded assertions: over-64-KiB valid streams still complete, while unterminated 2xx cap+1 bodies cancel and map to existing fixed provider failure with no global/platform call. At least one adapter proves first-op delivery while the remainder is still open. Existing pre-first-op retry remains unchanged and each attempt has its own bound; no multi-GB reproduction or paid endpoint is used.
- **Slice 2.5 source compatibility.** `AiServiceForResult` is the discriminated union from D7. `GenerateOptions.source` is optional and the `ai.generate` log writes `source: options.source ?? 'platform'`, so the unchanged 3.4-predecessor route keeps compiling and logs platform correctly. Existing generate tests prove that default; an explicit user-source test and the ai-services spy-logger test prove user source, protocol and model with no key/base URL/topic. Task 3.4 will pass the result's source explicitly.
- **Slice 2.5 documentation contract.** TECH §5.1 states the mock → user → platform → unavailable order and no-fallback/fresh-user rules. Deferred-beyond-M3.5 entries preserve the Non-Goals predicates exactly: `Provider.listModels()` and a model picker revive only when more than one model per user is required; the JSON-mode channel, capability flags and capability router revive when a model a real user needs cannot call tools; per-task models revive when M4 Grow exists and a task needs a different model. §5.3 has no remaining M3.5 JSON-mode promise; unrelated milestone history stays unchanged. Verification checks these predicates as well as stale-M3.5 text.

Other points:

- **Logging:** `providerId` for a user configuration is its protocol, and `model` is the user's model. `ai.generate` gains `source`. Base URLs and keys are never logged.
- **Ollama:** it is an `openai-compatible` configuration with an optional key. `createOpenAICompatibleProvider` takes `apiKey?`, and with no key it sends no `Authorization` header.
- **Slice 2.2 governing invariant:** every OpenAI-compatible turn sends `Authorization: Bearer <key>` only when a key is supplied; an omitted key produces no `Authorization` header and otherwise identical generation. Claude remains keyed.
- **Sibling surfaces:** the OpenAI options/factory and per-turn adapter path; keyed adapter and Claude tests; the shared provider contract and injected transport; task 2.4 probe construction; task 2.5 composition; TECH §5.3.
- **Alternative rejected:** read the user row first and override with mock after. That reads and decrypts in every verification run for no benefit, and makes the mock guarantee depend on code order inside a branch.

### D8. Generate API and editor

- **Route.** After body validation, the route calls `aiServiceFor(user.id)`.
  - `ai-unavailable` → 503 `ai-unavailable` (unchanged).
  - `provider-settings-unavailable` → 503 `provider-settings-unavailable`.
  - The stream `error` event data becomes `{ code, message, source }` with `source` ∈ `platform | user`. `done` is unchanged. The OpenAPI change is additive.
- **Slice 3.4 route and cache-retirement contract.** POST awaits `aiServiceFor(user.id)` only after valid JSON/schema, narrows its discriminated result, maps each non-service kind to the same-named 503 JSON code without provider work, and passes the complete service+source result into the existing event stream. `generate` receives that exact source; every terminal GenerationError frame includes it, while op/done, cancellation, fixed messages, stateless behavior and safe 500s stay unchanged. Route tests keep real handler/generate/mock-provider seams and cover both unavailable kinds, invalid-body-first, user service without a platform, and platform/user partial-output errors; existing composition tests own the actual decrypt/no-platform preconditions.
- **Slice 3.4 canonical cache cutover.** Exported `aiService()` and `createAiService()` and all source references disappear. One private platform-service helper retains the existing env→providerFromConfig mapping and platform/undefined cache solely for `aiServiceFor`'s `none` branch; it uses the already parsed env, never caches a throw, never caches user config/plaintext, and remains bypassed by the independent mock singleton before account access. Existing env mapping, idFactory, validation, mock pacing and cache tests migrate to `aiServiceFor` rather than being deleted: platform and undefined still cache, invalid env can compose after correction, user services remain fresh, and warm platform/undefined→mock override stays green. `providerFromConfig` and `connectionCheckFor` remain exported and unchanged.
- **Slice 3.4 publication evidence.** OpenAPI 503 examples name both `ai-unavailable` and `provider-settings-unavailable`; GenerateError requires source enum platform|user with additionalProperties:false, and its byte snapshot is identical. Existing smoke entries remain unchanged and must pass against mock with any stored user config. A patch changeset documents per-user generation, the new 503 code and source-tagged stream errors. Final verification includes route+composition+generate coverage, no legacy-symbol grep, contract, real dev smoke, dead-code/boundaries/docs/static gates; no client/settings-route/probe redesign or paid call.
- **Client.**
  - `http-generate-source.ts` reads the 503 body's `error` code: `provider-settings-unavailable` maps to the new `GenerateErrorCode`, and anything else stays `ai-unavailable`.
  - Error-frame parsing accepts an optional `source`.
  - The generation result carries `source` to the notice builder.
- **Notices.**
  - `provider-settings-unavailable` → `生成失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置`. It does not set the `AI 未配置` flag, because the user can fix it and retry in the same visit.
  - A stream error with `source: 'user'` appends `（使用的是你在设置页配置的模型，请检查设置）` to the existing notice.
- **Unchanged:** platform errors keep today's texts.
- **Slice 4.1 contract.** Preserve 401, non-503 statuses, malformed frames, cancellation and all existing no-source/platform notices byte for byte. The new code and optional `source` travel only through the map-owned error/result path; provider diagnostic `message` remains unread. `source: 'user'` adds the suffix to stream-error notices, while `provider-settings-unavailable` uses its own fixed text, sets no AI-unavailable flag, leaves map/undo untouched and permits another submit. Sibling surfaces are `GenerateErrorCode`/`GenerateError`, HTTP response/frame parsing, editor-store error handling and the notice builder. Unit seams are the HTTP adapter, notice builder and editor-store generation path. Server emission, settings UI and e2e remain non-goals; review focuses on compatibility, source validation, fixed texts and retryability.

### D9. Settings page and verification

- **Page.** `src/app/settings/page.tsx` is a server page like `/admin`: a heading `模型设置`, `返回导图列表`, `<SessionMenu/>`, and a client `ProviderSettingsForm` in `src/components/account/`.
- **Form fields.**
  - Protocol radios: `OpenAI 兼容` (default) and `Anthropic 原生`.
  - `Base URL`, with the hint `本地 Ollama：http://localhost:11434/v1，Key 可留空；需要支持工具调用的模型`.
  - `API Key`, a password input. While the protocol and base URL equal the saved ones, its placeholder is `已设置，留空保持不变`.
  - `模型`.
  - Buttons: `测试连接`, `保存`, `清除配置`.
- **Status texts.**
  - The current state reads `当前使用：平台默认模型` or `当前使用：自定义模型`.
  - When unavailable: `服务器未配置加密密钥，暂时无法使用自定义模型`, and only Clear stays enabled.
  - Test results: `连接成功`, `认证失败，请检查 API Key`, `无法连接，请检查 Base URL`, `连接超时（15 秒）`, `请求失败（HTTP <status>）`.
  - Save: `已保存`. Clear: `已清除，将使用平台默认模型`.
- **Failure texts** for the settings requests:
  - 400 `invalid-input` or 413: `填写的内容不符合要求，请检查后重试`. For `Anthropic 原生` with an empty key that cannot be kept: `Anthropic 原生协议需要填写 API Key`, checked in the form before sending and also shown for the 400.
  - 503 `settings-unavailable`: the unavailable banner.
  - 503 `provider-settings-unavailable` from Test: `已保存的 Key 无法使用，请重新填写 API Key`.
  - 401: the session-expiry notice `登录已过期，请在新标签页重新登录后继续编辑`.
  - 500 or a network failure: `操作失败，请稍后重试`.
- **Navigation.** `SessionMenu` shows `模型设置` (link to `/settings`) for every signed-in user. `/settings` joins `constraints.yaml` `key_ui_paths` and `e2e/smoke.spec.ts`.
- **Slice 4.2 form contract.** `ProviderSettingsForm` is a fetch-only client component with no router or infrastructure import. One GET per mount loads `{ available, settings }`; defaults are OpenAI-compatible with empty URL/model/key, while a stored view populates only protocol/baseUrl/model. Current source changes only after a successful save/clear (or initial load), never after Test. The key input is always cleared after save and its keep-placeholder is derived on every render from `settings.hasKey && protocol/baseUrl equality`; raw field values are never trimmed or normalized. Anthropic with an empty key and no keep match is rejected locally for both Test and Save with the fixed key-required text and zero request. Pending/initial states prevent duplicate or pre-load mutations; unavailable disables every input/action except Clear. Successful Test maps the five fixed results, Save consumes the safe response view, clears the key and confirms custom source, and Clear resets to defaults/platform source while preserving availability. Failure mapping is shared across Test/Save/Clear/initial GET: 400/413 generic input text (except the Anthropic key case), 401 fixed session-expiry text without navigation, 503 settings-unavailable switches to the unavailable state, Test-only 503 provider-settings-unavailable uses the stored-key text, and 500/network/malformed success responses use the generic failure text. All failures retain entered values and stored source. Tests use fake fetch only, cover StrictMode single-load/unmount safety, dynamic keep-placeholder, every result/failure/confirmation, unavailable Clear, no key prefill and no duplicate/pending request. Page/menu/routes/e2e remain out of scope.
- **Slice 4.2 session-binding follow-up (#436).** Capture `readCookie(document.cookie, SESSION_BINDING_COOKIE) ?? ''` once in the mount effect before the initial GET, retain it for that component instance through StrictMode and later cookie changes, and send `SESSION_BINDING_HEADER` on GET, Test, Save and Clear. JSON mutations keep their existing content type/body; an absent cookie sends an empty header rather than omitting it. Do not reread the cookie per request and do not change `requireUser`'s intentional missing-header compatibility for direct API callers. Unit tests prove all four requests with present/absent cookies and a post-mount account switch; a two-account E2E proves stale-tab Save returns 401 and account B's settings remain unchanged, with only that expected response declared to the console-noise collector.
- **Slice 4.3 page/navigation contract.** `src/app/settings/page.tsx` follows the admin server-page composition with `main[data-testid=settings-ready]`, heading `模型设置`, `/` back link, `SessionMenu` and the completed `ProviderSettingsForm`; the existing proxy matcher already requires a session, so proxy/auth logic is unchanged. `SessionMenu` renders one `/settings` link for both admin and non-admin sessions without altering the admin-only link or sign-out behavior. Add `/settings` to `key_ui_paths` and the authenticated regular-page route table in `e2e/smoke.spec.ts`; beyond the generic ready/screenshot/zero-console assertions, the browser walk asserts the heading, back link, visible form and session-menu settings link. Default e2e may show the form's unavailable state because the fixed test secret arrives only in 4.4; no save/test/clear is exercised in this slice. TDD evidence is a SessionMenu link RED before the menu change and an authenticated `/settings` e2e 404 RED before the page, followed by `pnpm verify-ui "settings"` GREEN with `.run/ui-evidence/settings.png`. A patch changeset publishes the newly reachable page/form. Full settings interactions and e2e-server secret changes remain 4.4.
- **E2E.**
  - In the default mode, `scripts/e2e-server.mjs` sets `PROVIDER_KEY_ENCRYPTION_SECRET` to a fixed, public, test-only value: base64 of 32 zero bytes. The low entropy is deliberate, so secret scanners do not flag it. This is safe because the default e2e server uses its own database (decision 0026) and only mock-run fake keys are ever stored there.
  - The live modes use a random per-run secret instead (D10).
  - With the mock forced, the e2e walk follows the spec scenario "Save, test and clear": it fills the form, tests it (`连接成功` from the mock probe), saves it and sees `hasKey`, generates (mock ops), and clears it.
  - A second run proves that a saved configuration does not bypass the mock.
  - The unavailable state is proven by unit tests of the form and the route, not by a second server.
  - **Slice 4.4 default-run contract.** After `.env` loading and env spreading, default mode explicitly sets the Next child's `PROVIDER_KEY_ENCRYPTION_SECRET` to base64 of 32 zero bytes alongside `AI_PROVIDER=mock`; either value inherited from the process or `.env` is overridden, while live modes remain unchanged until 5.1. `e2e/provider-settings.spec.ts` has two independent regular-user walks. The first follows fill → Test/连接成功 → Save/已保存/custom source+empty keyed input → generate a complete 17-node mock skeleton without notice → Clear/已清除/platform source, then verifies GET `settings:null`. The second follows save → Test/`连接成功` → generate for `http://127.0.0.1:1/v1` with a fake key/model, starting generation on an empty map and asserting the same fixed first-level mock texts, 17 nodes, stopped state and no notice; any attempted real endpoint use cannot produce that success. Both collect browser console/page errors and write named screenshots. Before the server change, a targeted run with process `PROVIDER_KEY_ENCRYPTION_SECRET=` must RED at unavailable/disabled settings despite any developer `.env`; after the change the same targeted command is GREEN. Final `pnpm e2e` runs every default spec with zero skipped tests and collects no live spec. No live/random-secret, Playwright selection, production or guardrail-script changes are included.

### D10. User-provider live acceptance

- **Mode.** `E2E_AI_LIVE=user` is a second live mode, run by a new script `pnpm e2e:live:user`.
  - **Child `AI_PROVIDER`.** The e2e server sets the child's `AI_PROVIDER` to the starting process's own value, or to the empty string when the process has none. It never deletes the key, because `next dev` (`@next/env`) refills only keys that are absent, so an empty string keeps `.env` out. An `AI_PROVIDER` from `.env` is therefore never used in this mode.
  - **Real run.** With no process value, the platform is unset, so success can only come from the user configuration.
  - **Rehearsal.** `AI_PROVIDER=mock pnpm e2e:live:user` exercises the same walk with the mock and no real request.
  - **Secret.** The server sets a random per-run `PROVIDER_KEY_ENCRYPTION_SECRET` (32 bytes from `crypto.randomBytes`), so a key saved during the run cannot be decrypted afterwards.
  - **CI and collection.** The same CI refusal applies to any non-empty `E2E_AI_LIVE`. `playwright.config.ts` accepts `user` and collects only the user spec in that mode.
- **Slice 5.1 server/guardrail contract.** Capture raw `E2E_AI_LIVE` and starting-process `AI_PROVIDER` before loading `.env`. Any nonempty live flag under the existing CI marker refuses before env loading, RNG, database derivation or child spawn, with the mode named in the fixed refusal. Default keeps forced mock plus the fixed 32-zero-byte secret. Mode `1` preserves the current process-over-.env provider behavior and overrides only the encryption secret with `randomBytes(32).toString('base64')`; mode `user` additionally sets child `AI_PROVIDER` to the captured process value or `''`, never deletes it and never inherits `.env`'s provider. Each server invocation generates its own live secret, never the default value. Guardrail fixtures first fail against the pre-5.1 server, then prove both CI refusals plus unrecognized nonempty `0` under CI with no child artifacts, default fixed secret, `.env` mock blocked as an explicitly present empty provider in user mode, process mock preserved in user mode paired with a non-default live secret (so the old default-mock path cannot pass vacuously), platform process-over-.env behavior unchanged, and both live modes producing canonical padded-base64 32-byte secrets that differ across two runs and from default. The recorder writes each secret to a separate artifact, never the ordinary AI record; a comparator accepts only file paths, validates decode length and exact canonical re-encoding, compares only inequality and reports fixed outcomes without values. Default fixed-secret and platform-precedence controls are regression checks and need not be RED. Fixtures leave no process/worktree residue. No live spec, Playwright collection, package script, rule-source edits or real provider run belongs to this slice.
- **Spec.** `e2e/ai-live-user-provider.spec.ts` is collected only in this mode.
  - It reads `E2E_LIVE_USER_BASE_URL`, `E2E_LIVE_USER_API_KEY` and `E2E_LIVE_USER_MODEL` from the process environment, and fails at once, naming the variable, if one is missing. It never prints values.
  - It fills `/settings` with protocol `OpenAI 兼容`, tests (`连接成功`), saves, and generates once from the fixed topic on a new map.
  - It asserts: no notice, depth 2 reached, nothing deeper.
  - In a real run (no process `AI_PROVIDER=mock`), it also asserts that the first-level texts are not the mock skeleton's fixed texts. A run that silently used the mock therefore fails.
  - It clears the configuration in a `finally` step and asserts that `GET` answers `settings: null`.
  - It records the first-node and completion timings without asserting them. PRD M3.5's acceptance is functional ("切换模型后同一功能都正常"), and latency stays M3's platform acceptance.
- **Slice 5.2 missing-variable guardrail follow-up (#435).** Reuse the f6 fixture whose `.env` contains no `E2E_LIVE_USER_*`. Make `expect_reject --absent` repeatable without changing existing single-absent behavior, then add three real Playwright `--list` cases that each omit exactly one required variable. Each must exit nonzero with `Missing required variable: <name>` and suppress both supplied sentinels; use dedicated values that do not collide with fixture `.env` model text. Collection starts neither webServer nor globalSetup. Mutation proof temporarily moves configuration reads from module evaluation into the test body: all three new guards must FAIL as phantom enforcement, after which the live spec is restored byte-for-byte. No live-spec production change, real provider call or paid run ships.
- **Cost:** two real calls per run (probe + generation).
- **Decision 0039:** decision 0044 amends it to this second exception, and the stale fact in 0039 is cross-linked.
- **Rule sources.** Every rule source that names `pnpm e2e:live` as the sole paid-key exception, or limits it to one generation per run, names both commands and their run sizes:
  - AGENTS Important Note 5, the Critical Paths row and the agent rules line;
  - CONTEXT Forbidden Logic;
  - decision 0002 Consequences;
  - `constraints.yaml` `verification`.

### D11. Generation time limit 120 s

- `DEFAULT_TIMEOUT_MS` becomes `120_000` for every provider (decision 0045). Local models are slower, and one limit is simpler than two.
- **Governing invariant:** one timer per generation starts once and spans retries; 120 s applies only when `timeoutMs` is omitted. Caller cancellation and an explicit timeout retain their existing behavior.
- **Sibling surfaces:** `linkAbort`, `runAttempts` and `classify`; the generate route's omitted `timeoutMs` and unchanged SSE outcomes; provider adapters; existing cancellation, custom-timeout, retry and logging tests; the ai-provider spec and TECH §5.
- **Seam under test:** the public `generate` async generator with fake timers and an injected provider.
- **Required evidence:** no provider abort at 119999 ms; provider abort plus `timeout` at 120000 ms; a provider finishing at 60000 ms retains its expected ops with no error or abort and logs `done` normally.
- Risk: a platform-key generation can now hold a provider call for up to 120 s. The other caps still bound the tokens, and quota (M4) bounds spend before deployment.

### D12. Documentation lands with the code

Each task updates what its own work makes stale:

- **CONTEXT:**
  - the ai and account rows;
  - the invariant "SSRF protection for user base URLs is required before the first deployment".
- **TECH** (each item lands with the task that makes it stale; tasks.md names the owner task):
  - §3: replace the `user_providers` line (it names `provider` and `default_model`) with D2's columns, and add the RLS and grants sentence beside the `maps` RLS paragraph;
  - §5.1: configuration sources;
  - §5.1 and §5.3 lines that promise the JSON channel, the router and per-task models "in M3.5": move them to "deferred beyond M3.5", with the Non-Goals' revival triggers;
  - §5.3: Ollama, and online Ollama not supported;
  - §8: settings routes, key encryption, SSRF;
  - §9: the M3.5 row;
  - §10: drop the online-Ollama question (decided), and keep the question about quota for user keys.
- **PRD:** 0.5, M3.5 acceptance `用户自定义提供方（OpenAI 兼容）可生成；Ollama 按 OpenAI 兼容接入，未实测`.
- **README:** Known Limitations (tool-calling models only, Ollama untested, URLs unrestricted locally).
- **Glossary:** **Provider settings**.
- **AGENTS command table:** `pnpm e2e:live:user`.
- **Decision records:**
  - 0044 (provider settings) records: encryption, the composition bridge, mock override, no fallback, the owner-ratified key-keep rule, unrestricted URLs until deployment, online Ollama not supported, and the live amendment of 0039. It also records partial supersession of 0002: the JSON channel and the router are deferred, with revival triggers.
  - 0045 (120 s limit).
  - After archive, the `ai-live-acceptance` Purpose line is updated to cover both opt-in live modes.

### Sketch seams under test

- **`aiServiceFor(userId)`.** It is the single place where mock override, user configuration, platform and unavailability are decided. Unit tests with a fake settings resolver prove the order without HTTP.
- **`PostgresProviderSettingsStore.forUser` plus migration 0002, against real Postgres** (`tests/integration/`). This is the only proof of RLS isolation, grants and the anthropic-key check.
- **The settings routes over the real handler** with `account-services` partly mocked, following the precedent of `src/app/api/maps/route.test.ts`. This proves the HTTP contract, the save rule and that no key material is returned.
- **Each adapter's probe over the injected `fetch`** (the shared provider test transport). This proves the status mapping without a network.
- **The mock e2e settings walk.** This is the one proof that page, routes, store, cipher and composition work together.

## Not yet specified

- Whether `max_tokens: 1` is accepted by every OpenAI-compatible server users will point at. Some may reject very small limits with a 400, which reads as `http-error 400`. The live run confirms dmxapi only.

## Risks / Trade-offs

- [The server fetches any user URL (SSRF)] → M3.5 is local-only. CONTEXT and TECH §8 record that the protection must land before the first deployment, alongside quota.
- [A lost or changed secret strands stored keys] → generation reports `provider-settings-unavailable`, and the user re-enters the key or clears the configuration. Rotation is a non-goal.
- [The 120 s limit holds platform calls longer] → the other caps are unchanged, and quota (M4) is required before deployment.
- [A tool-incapable local model fails generation] → the hint text, README Known Limitations, and the probe passing while generation fails with `invalid-output` or `provider-error` plus the settings suffix.
- [The live run spends money] → it is opt-in, makes two calls, and is refused under CI.
- [A user configuration silently replaced by mock in verification] → this is intentional and stated in the spec. The live mode is the only real-path proof.

## Migration Plan

- Migration 0002 is additive: a new table and grants. The application role was granted nothing on future tables, so the grants are explicit.
- Rollback: `git revert` of the slice plus dropping `user_providers` on local databases. Nothing is deployed.
- With the secret unset and no stored configurations, the feature is inert, and generation behaves as in M3 apart from the 120 s limit. A stored configuration under a removed secret answers `provider-settings-unavailable`.
