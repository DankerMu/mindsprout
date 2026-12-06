# Tasks

## Conventions

**Module boundaries.** Follow `AGENTS.md ## Directory Map` and design D1:

- Provider settings belong to `account` (domain, application and infrastructure).
- `ai` never imports `account`; the composition root `src/app/server/` bridges them with a plain `ProviderConfig`.
- Only `src/app/server/ai-services.ts` constructs adapters.
- Components never import infrastructure.

**Tests and docs.**

- TDD is required, and coverage is ≥ 90% per file. Every new `src/**` file ships its paired test.
- Each task lands the docs its own work makes stale (design D12); each task names its doc lines.
- **Critical Paths.** These are `db/migrations/`, `src/contexts/account/`, `src/contexts/ai/infrastructure/providers/`, `src/app/api/`, `src/app/server/`, `constraints.yaml`, `AGENTS.md`, `scripts/e2e-server.mjs`, `playwright.config.ts` and `scripts/test-guardrails.sh`.
  - A task that edits one of them flags it in its PR.
  - Account and migration tasks attach real-Postgres `pnpm test:integration` evidence.
  - Tasks that touch `constraints.yaml`, `AGENTS.md`, the e2e server or the Playwright config attach `pnpm test:guardrails`.

**No real key.** Every task verifies with the mock provider or injected wire fixtures. The only exception is 5.3, the owner's opt-in live run (decision 0039, as amended by 0044).

**Verification tiers.**

| Tier        | What it is                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------- |
| unit        | Vitest in node or jsdom; the per-file coverage gate.                                           |
| integration | `pnpm test:integration` against real Postgres (RLS, grants, migrations).                       |
| contract    | `pnpm test:contract` (OpenAPI snapshot).                                                       |
| smoke       | `pnpm dev:bg && pnpm smoke` (hurl); the verification server forces the mock.                   |
| e2e         | `pnpm e2e` (Playwright, own server and database, mock provider, fixed test encryption secret). |
| live        | `pnpm e2e:live:user`, local only, with the owner's key (5.3).                                  |

**Scenario naming.** A task's verify clause names the spec scenarios it proves.

**External dependency.** `PUT` and the test route (3.2, 3.3) read bodies through the bounded body reader from issue #369 (design D5), so they depend on #369.

**Ordering.** Every edge below is a real dependency:

1. These have no prerequisites: 1.1, 1.2, 1.3, 2.1, 2.2, 2.3, 4.1, 4.2 and 6.1.
2. Account:
   - 1.4 needs 1.1 and 1.2.
   - 1.5 needs 1.4.
   - 1.6 needs 1.3 and 1.4.
   - 1.7 needs 1.5 and 1.6.
3. AI:
   - 2.4 needs 2.2 and 2.3.
   - 2.5 needs 1.7 and 2.2.
   - 2.6 needs 2.4 and 2.5.
4. Routes:
   - 3.1 needs 1.7.
   - 3.2 needs 3.1 and #369.
   - 3.3 needs 2.6 and 3.2.
   - 3.4 needs 2.5.
5. UI:
   - 4.3 needs 3.3 and 4.2.
   - 4.4 needs 3.4, 4.1 and 4.3.
6. Live:
   - 5.1 needs 4.4 and 6.1.
   - 5.2 needs 5.1.
   - 5.3 needs every task except 6.2.
7. 6.2 needs 5.3.

## 1. Provider settings storage (account)

- [x] 1.1 Add `PROVIDER_KEY_ENCRYPTION_SECRET` to `src/shared/env.ts` (design D3).
  - It is empty-as-unset, and when set it must be canonical standard base64 of exactly 32 bytes.
  - Export the http(s) base-URL rule from `src/shared/` so that settings validation (1.4) reuses it.
  - In `.env.example`, keep the variable empty and add a comment: generate a value with `openssl rand -base64 32`.
  - Verify (unit, `src/shared/env.test.ts`):
    - ai-provider "Malformed encryption secret": 16 bytes, non-canonical padding and non-base64 each throw an `EnvConfigError` whose `fields` include the variable. No message contains the value.
    - "Example environment loads".
    - A valid 32-byte value loads.
    - Existing env tests stay green.
  - Slice must preserve: empty-as-unset for every AI variable, all existing provider validation, base URLs without trimming or normalising, and `EnvConfigError` diagnostics that name fields but never values. Downstream 1.4 imports the same base-URL schema.
  - Selected risk packs and evidence:
    - Public API / CLI / script entry: the exported shared base-URL schema is exercised through `loadEnv`; 1.4 is its declared downstream consumer.
    - Config / project setup and Schema / columns / units / field names: malformed, valid and unset secret cases run in `src/shared/env.test.ts`.
    - Auth / permissions / secrets and Error handling / rollback / partial outputs: every malformed-secret assertion checks `EnvConfigError.fields` and absence of the input value.
    - Legacy compatibility / examples: verbatim `.env.example` and all existing env tests must pass with no behavior change to existing variables.
    - Documentation / migration notes: `.env.example` retains an empty value and documents `openssl rand -base64 32`.
  - Not selected: File IO / path safety / overwrite (only the existing test reads the example); Concurrency / shared state / ordering and Resource limits / large input / discovery (pure synchronous validation with fixed-size output); Release / packaging / dependency compatibility (no dependency or package change).
- [x] 1.2 Add the `SecretCipher` port and the fixed `SecretCipherError` in `account/domain/provider-settings.ts`, and `AesGcmSecretCipher` in `account/infrastructure/secret-cipher.ts` (design D3).
  - The cipher uses AES-256-GCM with a 12-byte random IV, a 16-byte tag and the user id as AAD.
  - The stored form is `aes-256-gcm$<iv>$<tag>$<ct>`, in canonical padded base64.
  - TECH §8 gains the key-encryption paragraph.
  - Verify (unit):
    - Round trip.
    - A fresh IV per encryption: the same plaintext gives different output.
    - Decryption fails with `SecretCipherError` and no cause in each of these cases: wrong secret; another user id (provider-settings "Ciphertext moved to another user" at the cipher level); flipped tag byte; flipped ciphertext byte; malformed string (wrong prefix, wrong part count, non-canonical base64).
    - No output contains the plaintext.
  - Slice must preserve: existing scrypt and token behavior; canonical padded standard base64 has one implementation. Downstream 1.4 consumes the `SecretCipher` port, and 1.7 constructs the adapter from the 32-byte environment secret.
  - Selected risk packs and evidence:
    - Public API / CLI / script entry and Schema / columns / units / field names: unit tests exercise the domain port and exact `aes-256-gcm$<iv>$<tag>$<ct>` shape.
    - Auth / permissions / secrets: wrong-secret and wrong-user AAD cases fail closed; no output or error contains plaintext.
    - Resource limits / large input / discovery and Error handling / rollback / partial outputs: malformed input tests cover prefix, part count, non-canonical base64, tag and ciphertext tampering with fixed `SecretCipherError` and no cause.
    - Legacy compatibility / examples: existing `crypto.test.ts` and all account tests remain green when canonical decoding is reused.
    - Documentation / migration notes: TECH §8 states the cipher, owner binding and stored format without documenting rotation as supported.
  - Not selected: Config / project setup (environment loading landed in 1.1 and composition is 1.7); File IO / path safety / overwrite (none); Concurrency / shared state / ordering (each operation is independent); Release / packaging / dependency compatibility (`node:crypto` only).
- [x] 1.3 Add `db/migrations/0002_user_providers.sql` (design D2).
  - It contains the table, the checks, forced RLS, the `user_providers_owner` policy and the `mindsprout_app` grants.
  - TECH §3: replace the `user_providers` line with D2's columns, and add the RLS and grants sentence beside the `maps` RLS paragraph.
  - Verify (integration, real Postgres):
    - provider-settings "Another user's row is invisible" and "No identity".
    - An `anthropic` row with a null key is rejected by the check.
    - Deleting a user cascades.
    - The application role has exactly select, insert, update and delete, and is not the owner.
    - The migration applies atomically with its `schema_migrations` row (the `db-migrate.test.ts` pattern).
  - Slice must preserve: 0001's columns, constraints, indexes and cascades; maps' forced RLS and CRUD; users/sessions' existing no-RLS privilege boundaries; `mindsprout_app` as non-owner, non-SUPERUSER and non-BYPASSRLS. `accounts-schema.test.ts` stays green and migration re-runs remain no-ops. Downstream 1.6 accesses the table only through `PostgresProviderSettingsStore.forUser` under RLS.
  - Selected risk packs and evidence:
    - Schema / columns / units / field names: real-Postgres `provider-settings-schema.test.ts` asserts the D2 catalog column order/types/nullability, `updated_at` default, primary/foreign keys and both checks. Invalid protocol and `anthropic` with `encrypted_key = NULL` reject with a check violation and leave no row.
    - Auth / permissions / secrets: under the application role, missing and empty identities return zero rows, update/delete affect zero rows, and insert fails through RLS. User B cannot read/update/delete A's row and A stays unchanged. Catalogs prove enabled+forced RLS, exactly SELECT/INSERT/UPDATE/DELETE for `mindsprout_app`, and a different table owner.
    - Concurrency / shared state / ordering and Error handling / rollback / partial outputs: `db-migrate.test.ts` runs unmodified 0001 then 0002 through the real runner. A test trigger rejects only 0002's `schema_migrations` insert; 0001 remains while the 0002 record, `user_providers` table/policy and its grants roll back. After removing the trigger, 0001/0002 record in order and a further re-run is a no-op.
    - Legacy compatibility / examples: deleting user A cascades A's provider, session and map rows while B's rows remain; migration 0001, `accounts-schema.test.ts` and every other integration test remain green under `pnpm test:integration`.
    - Documentation / migration notes: TECH §3 lists the D2 columns and the RLS/grants contract beside the existing maps paragraph; `pnpm docs:check` passes.
  - Not selected: Public API / CLI / script entry (the existing migration runner interface is unchanged); Config / project setup and File IO / path safety / overwrite (no config or path handling added); Resource limits / large input / discovery (fixed DDL); Release / packaging / dependency compatibility (no dependency/package change).
- [x] 1.4 Add the `ProviderSettings` entity, validation, the `ProviderSettingsRepository` port, and the use cases `getProviderSettings`, `saveProviderSettings` and `clearProviderSettings` (design D4). Use in-memory fakes for the repository and the cipher.
  - Verify (unit):
    - provider-settings "Ollama-style configuration without a key", "Anthropic without a key", "Scheme-less base URL", "Non-http scheme", "Blank model", "Bounds" and "Missing and empty key are the same".
    - "Change the model only", "Change the base URL without a key", "Change only the protocol without a key", and "Anthropic endpoint change without a key" (the store is untouched).
    - Unknown and missing fields give `invalid-input`.
    - No result carries ciphertext or a key.
- [x] 1.5 Add `resolveProviderCredentials(userId)` and `resolveTestConfig(userId, input)` (design D4, D7 step 2).
  - Verify (unit, fakes):
    - `resolveProviderCredentials` returns `none`, the decrypted config, or `unavailable` in two cases: a row exists but no cipher is available (a keyless row too), or decryption fails.
    - `resolveTestConfig` applies the key rule: a blank key with the stored protocol and base URL uses the decrypted stored key, and a changed endpoint uses none. It returns `unavailable` when the stored key is needed and fails to decrypt.
    - A changed endpoint with a new non-empty key returns that key verbatim without decrypting the old one. Unknown fields are `invalid-input` without decryption; valid Anthropic input selecting no key is `invalid-input` without saving.
    - Cipher fakes assert the exact stored ciphertext and requested user id. Selected-ciphertext `SecretCipherError` is `unavailable`; unexpected cipher/repository errors propagate. No supplied/decrypted key, ciphertext or raw base URL is logged.
- [x] 1.6 Add `PostgresProviderSettingsStore.forUser(userId)` in `account/infrastructure/provider-settings-store.ts` (design D2).
  - `get` and idempotent `clear` each run in one transaction that sets `app.user_id` first. `save` and `clear` acquire the same namespaced per-user `pg_advisory_xact_lock` before reading or deleting, including when no row exists. `save` then locks the current row `FOR UPDATE`, invokes the application-owned mutation once, upserts and returns the actual saved record.
  - Verify (integration):
    - Save, read and clear as one user.
    - Concurrent model-only/endpoint-change, blank-save/clear and blank-save/key-replacement interleavings cannot resurrect stale ciphertext and match a valid serial ordering.
    - On an empty configuration, two same-endpoint OpenAI connections (one keyed/model A, one blank/model B) serialize through the advisory lock; either valid order retains the key with the last model, never keyless model B.
    - The RLS isolation scenarios through the store, as two users.
    - provider-settings "Ciphertext at rest" with the real cipher: the stored column holds no 4-character substring of the key.
    - "Clear twice".
- [x] 1.7 Compose provider settings in `src/app/server/account-services.ts`.
  - A cipher is built only when the secret is set.
  - `providerSettingsForUser(userId)` exposes the five use cases with `available`.
  - Update CONTEXT's account row.
  - Verify (unit, store and env mocked):
    - Without the secret, `available` is `false`, saving reports unavailable, get and clear work, and credential resolution of a stored row reports `unavailable`.
    - With the secret, the use cases are wired to the store and the cipher of the same user.

Suggested fixture level: expanded - Critical Path (`db/migrations/`, `src/contexts/account/`): key encryption, RLS isolation and a new secret; a slip leaks a user's key or another user's configuration.
Minimal mergeable slice: 1.1 - the env field is self-contained. 1.2 and 1.3 are each green alone (cipher unit tests; migration integration tests). 1.4 joins 1.1 and 1.2; 1.5 and 1.6 each need only 1.4 (1.6 also 1.3); 1.7 composes on top.

## 2. Provider resolution and probes (ai)

- [x] 2.1 Raise `DEFAULT_TIMEOUT_MS` in `ai/application/generate.ts` to `120_000` (design D11).
  - Add decision record 0045 in `decisions/implemented/`, with the risk "platform calls held up to 120 s, bounded by the caps and M4 quota".
  - Update TECH §5 and every doc line that states 30 s.
  - Verify (unit, fake timers): ai-provider "Slow provider" (abort at 120 s, not before) and "Slow but within the limit" (a 60 s finish ends normally). `pnpm decisions:check` passes.
  - Decision-ID ordering only: 6.1 landed the actual 0044 record before this task adds 0045; there is no code dependency. Decision 0045 is kind `feature`, with complete implemented-zone frontmatter, all mandatory sections and a write-time supersession search.
  - Slice must preserve: caller cancellation, one total timer across retries, no timeout retry, custom `timeoutMs`, fixed diagnostics/logging, and every node/turn/token/attempt cap. The generate route and every provider continue to consume the same default.
  - Selected risk packs and evidence:
    - Concurrency / shared state / ordering and Error handling / rollback / partial outputs: `generate.test.ts` fake timers assert no abort at 119999 ms, abort and `timeout` at 120000 ms, the same limit across both attempts, and no timeout retry.
    - Resource limits / large input / discovery: decision 0045 records the 120 s platform-call exposure and its token-cap/M4-quota bounds; no other cap changes.
    - Legacy compatibility / examples: a provider finishing at 60 s retains its ops with no error/abort and normal `done` logging; custom timeout, caller abort, retry and logging tests stay green.
    - Documentation / migration notes: decision 0045 is implemented with mandatory alternatives/consequences; TECH §5 states 120 s; `pnpm decisions:check`, `pnpm docs:check` and a grep over docs/README/CONTEXT find no stale 30 s generation limit.
  - Not selected: Public API / CLI / script entry (signature unchanged); Config / project setup, File IO / path safety / overwrite, Schema / columns / units / field names and Auth / permissions / secrets (none touched); Release / packaging / dependency compatibility (no dependency/package change).
- [x] 2.2 Make the OpenAI-compatible adapter's `apiKey` optional (design D7).
  - TECH §5.3: Ollama as a keyless OpenAI-compatible configuration, tool-calling models only, and online Ollama not supported.
  - Verify (unit, injected fetch): ai-provider "Keyless local endpoint", with no `Authorization` header on any turn. The shared contract suite passes unchanged with and without a key.
  - Slice must preserve: a supplied key is sent only as `Authorization: Bearer` on every turn; Claude still requires its key; base URL, model, injected transport, retry/cancellation and output behavior are unchanged. Downstream 2.4 reuses the adapter's key handling for probes, and 2.5 composes user configurations.
  - Selected risk packs and evidence:
    - Public API / CLI / script entry: `createOpenAICompatibleProvider` accepts `apiKey?`; typecheck and both keyed/keyless factory configurations cover the contract.
    - Auth / permissions / secrets and Concurrency / shared state / ordering: with `apiKey` omitted, two successful tool-call replies produce exactly two recorded requests, neither with `Authorization`, and the emitted ops equal the keyed generation result. Existing keyed tests assert no alternate key location.
    - Legacy compatibility / examples and Error handling / rollback / partial outputs: the unchanged `describeProviderContract` suite runs once with a key and once without; all existing OpenAI adapter error/stream tests stay green.
    - Documentation / migration notes: TECH §5.3 documents keyless Ollama, tool-calling-only models and no online-Ollama support; `pnpm docs:check` passes.
  - Not selected: Config / project setup, File IO / path safety / overwrite, Schema / columns / units / field names and Resource limits / large input / discovery (none touched); Release / packaging / dependency compatibility (no dependency change and no user-accessible keyless path until 2.5, whose composition carries the release note).
- [x] 2.3 Add the `ConnectionCheck` port and the `ConnectionResult` type in `ai/application/provider.ts`, and the Claude-protocol probe in `providers/anthropic.ts` (design D6).
  - The probe is one non-streaming `messages.create`: `max_tokens: 1`, message `ping`, `maxRetries: 0`, no tools and no beta options, with the adapter's key-header handling.
  - Verify (unit, shared injected transport):
    - The request body has exactly those fields, and the key appears only as `x-api-key`.
    - 200 gives `ok`; 401 and 403 give `auth-failed`; 404 and 500 give `http-error` with the status.
    - A fetch rejection gives `unreachable`.
    - A stalled body gives `timeout` at 15 s (fake timers) and aborts the request.
    - No result carries body text.
  - Slice must preserve: generation uses the same client defaults (key only as x-api-key, baseURL behavior, maxRetries 0, logs/telemetry off and injected fetch), with all existing Claude generation tests green. Downstream 2.4 supplies the other protocols, 2.6 selects a probe and 3.3 exposes only result/status.
  - Selected risk packs and evidence:
    - Public API / CLI / script entry and Schema / columns / units / field names: typecheck plus direct port-level tests cover the `ConnectionCheck` signature and exact discriminated `ConnectionResult` shapes.
    - Auth / permissions / secrets: exact request assertions prove one non-streaming `messages.create`, only model/max_tokens=1/ping fields, no tools/fallbacks/effort/beta options, and the key only as x-api-key.
    - Concurrency / shared state / ordering and Resource limits / large input / discovery: fake timers prove no abort at 14999 ms, then request abort and `timeout` at 15000 ms; one request and no retry.
    - Legacy compatibility / examples: the existing Claude generation suite passes after sharing client construction.
    - Error handling / rollback / partial outputs: 200, 401, 403, 404, 500, fetch rejection and stalled body map exactly; no result contains response body, error message or cause.
  - Not selected: Config / project setup, File IO / path safety / overwrite (none); Documentation / migration notes (no doc surface in this task); Release / packaging / dependency compatibility (no dependency or user-accessible route until 3.3, which carries the release note).
- [x] 2.4 Add the OpenAI-compatible probe in `providers/openai-compatible.ts` and the mock probe in `providers/mock.ts` (design D6).
  - The OpenAI-compatible probe is one `generateText` with `maxOutputTokens: 1`, `maxRetries: 0` and telemetry off. Installed AI SDK 7 has no `GenerateTextOptions.onError`; pass no unsupported callback and no cast. Extract the existing HTTP status mapper into one neutral provider helper with a paired test and mechanically migrate Claude to it.
  - Verify (unit, shared injected transport):
    - The same result mapping as 2.3, with and without a key.
    - The request carries `max_tokens: 1`.
    - The mock probe resolves `ok`, and its fetch spy is never called.
- [x] 2.5 Recompose `src/app/server/ai-services.ts` around `providerFromConfig(config)` and `aiServiceFor(userId)` (design D1, D7).
  - Add `source` to `GenerateOptions` and to the `ai.generate` log event in `ai/application/generate.ts`.
  - TECH §5.1: configuration sources. Move the "M3.5" promises (JSON channel, router, per-task models) to "deferred beyond M3.5", with their revival triggers.
  - Verify (unit, settings resolver and adapters faked):
    - ai-provider "User configuration wins", "Mock overrides user configuration" (the resolver is never called), "No fallback after a user failure" (at the service level: the user config is selected and the platform factory is not invoked), "Undecryptable key", "Secret removed after saving", "Secret unset and nothing stored" and "No configuration anywhere".
    - The platform service stays cached, and user services are built per call.
    - "User configuration logged by source only", with a spy logger.
- [x] 2.6 Add `connectionCheckFor(config)` in `ai-services.ts` (design D6, D7).
  - It returns the mock probe when the platform is `mock`; otherwise it returns the probe for the config's protocol.
  - Verify (unit): under a `mock` platform the adapter probes are never constructed, including incomplete configs that skip validation; otherwise the matching probe receives the config even when platform and config protocols differ.
  - Verify (unit): non-mock missing Anthropic apiKey and OpenAI-compatible baseURL throw synchronously with the field name before either vendor probe factory, with no generation/account/log/network side effect.

Suggested fixture level: expanded - Critical Path (`src/contexts/ai/infrastructure/providers/`, `src/app/server/`): billing and key handling; the resolution order is the mock-only guarantee.
Minimal mergeable slice: 2.1 - the time limit is a one-constant change with its tests and decision. 2.2 and 2.3 are independent of each other. 2.4 joins them. 2.5 needs 1.7 and 2.2. 2.6 joins 2.4 and 2.5.

## 3. Routes

- [x] 3.1 Add `GET` and `DELETE /api/settings/provider` (design D5).
  - Register them in `schemas/openapi.yaml` (GET 200/401/500; DELETE 204/401/415/500), in `smoke/api.hurl` (401 for both; 415 for DELETE), and in `constraints.yaml` `key_api_routes`.
  - TECH §8 gains the settings routes.
  - Verify (unit, real handlers with `account-services` partly mocked, the `maps/route.test.ts` precedent):
    - provider-settings "Signed out" (including a Session binding mismatch), "Content type checked first" (DELETE) and "Clear twice".
    - GET with and without the secret, and with and without a row.
    - "Key never returned" for GET.
  - Verify (contract, smoke and gates): `pnpm test:contract`, `pnpm dev:bg && pnpm smoke`, `pnpm test:guardrails`.
- [x] 3.2 Add `PUT /api/settings/provider` (design D4, D5).
  - Register it in OpenAPI (200/400/401/413/415/503/500) and smoke (401 and 415); reuse the existing `/api/settings/provider` `key_api_routes` entry without duplication.
  - Update TECH §8 and add a patch changeset for the save route.
  - Verify (unit):
    - provider-settings "Save and read back", "Secret not configured", "Body cap" (8192 and 8193 bytes, by `content-length` and by a streamed body without one) and "Content type checked first".
    - "Key never returned" for PUT.
    - The check order 415 → 401 → 413 → 400 → 503.
  - Verify (contract, smoke and gates) as in 3.1.
- [x] 3.3 Add `POST /api/settings/provider/test` (design D5, D6).
  - It uses `resolveTestConfig` and `connectionCheckFor`.
  - Register it in OpenAPI (200/400/401/413/415/both 503/500), smoke (401 and 415) and `key_api_routes`. TECH §8 gains the test route; add a patch changeset.
  - Verify (unit):
    - provider-settings "Wrong key", "Endpoint rejects the request", "Nothing listening" and "Slow endpoint", with checks faked per result.
    - "Mock platform": the real mock probe is used, with and without the secret.
    - "Stored key cannot be decrypted", "Test uses the stored key only for the same endpoint" and "Test never returns the key".
    - 503 `settings-unavailable` without the secret on a non-mock platform: schema-invalid input is 400 before composition, resolver-only Anthropic key-rule rejection is 400 before the no-secret mapping, and otherwise-valid input is 503.
    - provider-settings "Signed out" (including Session binding mismatch), "Content type checked first" and "Body cap": declared/streamed 8192 bytes reaches ordinary validation (otherwise-invalid input is 400), 8193 is 413 before composition/resolution/probe work, with full 415 → 401 → 413 → 400 precedence.
    - Safe unexpected 500s for session, body-read, env, composition, resolver, factory and check failures, with allow-listed `settings.provider.test.failed` diagnostics and no secret/endpoint/detail disclosure.
    - The `settings.provider.test` log carries exactly event, protocol, result, and status only for `http-error`; every 200 body is the exact closed result.
  - Verify (contract, smoke and gates) as in 3.1.
- [x] 3.4 Switch `POST /api/ai/generate` to `aiServiceFor(user.id)` (design D8).
  - Add 503 `provider-settings-unavailable` and `source` in `error` events, and update OpenAPI.
  - Delete the env-only `aiService()` / `createAiService` exports and every source reference once the route no longer uses them; keep one private platform cache for `aiServiceFor` and migrate its env mapping/validation/idFactory/pacing/cache scenarios to `aiServiceFor` rather than dropping behavior coverage.
  - Update the OpenAPI byte snapshot and add a patch changeset for per-user generation, the new 503 code and source-tagged stream errors.
  - Verify (unit, real handler, real generate, real mock provider):
    - ai-generate-api "Key cannot be decrypted", "Secret removed after saving" and "Invalid body first".
    - "AI disabled", with the precondition that the user has no configuration.
    - "User configuration without a platform provider".
    - "Error after partial output" (`source: "platform"`) and "Error from a user configuration" (`source: "user"`).
  - Verify (contract): ai-generate-api "Contract snapshot". The smoke generate entries pass unchanged.

Suggested fixture level: expanded - Critical Path (`src/app/api/`, `src/app/server/`, `constraints.yaml`): new authenticated routes that handle keys, plus a changed public stream contract.
Minimal mergeable slice: 3.4 - the generate switch needs only 2.5 and is independent of the settings routes. 3.1 (body-less GET and DELETE) needs only 1.7. 3.2 adds PUT once #369 lands. 3.3 adds the test route on top.

## 4. Editor, settings page and end-to-end proof

- [x] 4.1 Extend `http-generate-source.ts` and `generation-notice.ts` (design D8).
  - A 503 body with `provider-settings-unavailable` maps to its own `GenerateErrorCode`.
  - Error frames accept an optional `source`.
  - The notices gain the unavailable text and the user-source suffix. The unavailable case does not set the `AI 未配置` flag.
  - Verify (unit):
    - topic-generation "User configuration unavailable" (the form can still submit) and "User provider error".
    - "AI unavailable" is unchanged.
    - A frame without `source` keeps today's text.
- [x] 4.2 Add the client component `ProviderSettingsForm` in `src/components/account/` (design D9).
  - Verify (unit, jsdom, fetch faked):
    - provider-settings "Reload after saving a key", "Unavailable", "Anthropic endpoint change without a key in the form", "Save fails" and "Session expired while saving".
    - Every test-result text and every failure text.
    - The save and clear confirmations and the current-source line.
    - The key input is never pre-filled.
- [x] 4.3 Add the `/settings` page (`src/app/settings/page.tsx`) and the `模型设置` link in `SessionMenu` (design D9).
  - Add `/settings` to `constraints.yaml` `key_ui_paths` and `e2e/smoke.spec.ts`; add a patch changeset for the newly reachable page/form.
  - Verify:
    - Unit: the `SessionMenu` link.
    - e2e: `pnpm verify-ui "settings"`, with a screenshot and zero console errors.
    - `pnpm test:guardrails`.
- [x] 4.4 Prove the settings walk and the mock override end to end (design D9).
  - `scripts/e2e-server.mjs` sets the fixed public test secret (base64 of 32 zero bytes) in the default mode.
  - Add `e2e/provider-settings.spec.ts`:
    - provider-settings "Save, test and clear";
    - ai-live-acceptance "Stored user configuration under the mock": save a configuration pointing at an unroutable URL; a generation on an empty map then streams the mock skeleton with no notice.
  - Verify:
    - `pnpm e2e` is green with zero skipped tests.
    - ai-live-acceptance "Default e2e" and "Default mode can save settings".
    - `pnpm test:guardrails`.

Suggested fixture level: expanded - 4.4 changes the e2e server (gate integrity) and is the one proof that page, routes, store, cipher and composition work together; 4.1 to 4.3 are UI logic over fixed contracts and are the smaller part of the risk.
Minimal mergeable slice: 4.1 - the client mapping is unit-tested alone and inert until 3.4 emits the new codes. 4.2 is independent and fetch-faked. 4.3 needs 3.3 and 4.2. 4.4 needs 3.4, 4.1 and 4.3.

## 5. User-provider live acceptance

- [x] 5.1 Add the `E2E_AI_LIVE=user` server mode in `scripts/e2e-server.mjs` (design D10).
  - The child's `AI_PROVIDER` is the starting process's value, or the empty string; it is never deleted.
  - Both live modes use a random per-run secret.
  - The CI refusal applies to any non-empty `E2E_AI_LIVE`.
  - Add guardrail fixtures in `scripts/test-guardrails.sh`.
  - Verify (`pnpm test:guardrails`):
    - ai-live-acceptance "Live under CI refused", for both modes.
    - ".env cannot inject the mock": `.env` with `AI_PROVIDER=mock`; the child sees an empty value.
    - A process `AI_PROVIDER=mock` reaches the child in `user` mode.
    - "Live secret differs per run".
    - "Process environment wins in live mode" is unchanged.
- [x] 5.2 Add `e2e/ai-live-user-provider.spec.ts`, its collection rule in `playwright.config.ts` (`E2E_AI_LIVE` may be `user`), and `pnpm e2e:live:user` (design D10).
  - Add the collection guardrail: `user` mode lists exactly this spec, `1` lists only the platform spec, and the default run lists neither.
  - With the owner's acceptance of the AGENTS edits, as in M3, update every paid-key rule source to name both live commands and their run sizes:
    - AGENTS daily-command table;
    - AGENTS Verification Matrix live row;
    - AGENTS Important Note 5, the Critical Paths row and the agent rules line;
    - CONTEXT Forbidden Logic;
    - decision 0002 Consequences;
    - a `constraints.yaml` `verification` entry for the new command.
  - Verify:
    - ai-live-acceptance "Rehearsal": `AI_PROVIDER=mock pnpm e2e:live:user` with placeholder values completes with no real request.
    - ai-live-acceptance "Missing variable": `pnpm test:guardrails` runs three real Playwright collection fixtures, each omitting one required variable.
    - `pnpm test:guardrails`.
    - A grep showing `e2e:live:user` in `package.json`, AGENTS and `constraints.yaml`.
- [ ] 5.3 Owner live run.
  - Run `pnpm e2e:live:user` once, with dmxapi's OpenAI-compatible base URL, the owner's key and `deepseek-v4.1-flash-1017`, all passed by variable name, and no process `AI_PROVIDER`.
  - Verify (live): ai-live-acceptance "Live run with a DeepSeek user configuration". Post the timings and the result on the Epic. A search of the live logs for the key value finds 0 matches.

Suggested fixture level: expanded - gate integrity (`scripts/e2e-server.mjs`, `playwright.config.ts`, `scripts/test-guardrails.sh`, `AGENTS.md`, `constraints.yaml`) and the only path that spends a real key.
Minimal mergeable slice: 5.1 - the server mode, its CI refusal and its environment fixtures are provable without the spec. 5.2 adds the spec, the collection rule with its own fixture, and the rule sources. 5.3 is evidence only.

## 6. Decisions and documentation

- [x] 6.1 Add decision 0044 "User-supplied provider settings" as `proposed` (design D1, D3, D4, D7, D10).
  - It records:
    - ciphertext with owner AAD;
    - the composition-root bridge;
    - mock override and no fallback;
    - the owner-ratified key-keep rule;
    - unrestricted base URLs until the first deployment;
    - online Ollama not supported;
    - the second live exception amending 0039;
    - the partial supersession of 0002 (JSON channel and router deferred, with revival triggers).
  - Cross-link 0039 and 0002.
  - Update CONTEXT:
    - the ai row ("receives a resolved provider configuration from the composition root");
    - a new invariant: SSRF protection for user base URLs is required before the first deployment, alongside quota.
  - Add **Provider settings** to the glossary.
  - TECH §8: add the SSRF note: the server fetches user base URLs unrestricted while MindSprout is local-only, and protection is required before the first deployment, alongside quota.
  - TECH §10: drop the online-Ollama question (decided); keep the quota question.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass.
- [ ] 6.2 Close-out docs.
  - Move decision 0044 to `implemented/`.
  - PRD 0.5, with the M3.5 acceptance `用户自定义提供方（OpenAI 兼容）可生成；Ollama 按 OpenAI 兼容接入，未实测`.
  - TECH §9.
  - README: check M3.5 in the roadmap, and update Known Limitations (tool-calling models only, Ollama not live-tested and not supported online, base URLs unrestricted while local-only).
  - At archive, set the `ai-live-acceptance` Purpose to cover both opt-in live modes.
  - Verify: `pnpm decisions:check` and `pnpm docs:check` pass.

Suggested fixture level: none - documentation and decision records only; the checks are the docs and decisions gates.
Minimal mergeable slice: 6.1 - the proposed record and the CONTEXT and glossary entries merge alone; 6.2 waits for the live evidence.

## 7. Acceptance review follow-ups

- [x] 7.1 Bind every `ProviderSettingsForm` request to the mount-time account (#436).
  - Capture the session-binding cookie once per component instance before the initial GET; send that exact header on GET, Test, Save and Clear, including an empty header when absent.
  - Unit tests, red before the fix and green after: all four requests with a present cookie, all four with an absent cookie, and Test/Save/Clear after the cookie changes post-mount.
  - E2E: account A fills `/settings`; another page signs A out and registers B; A's stale Save returns 401, and B's settings remain unchanged. Declare only that expected 401 and retain zero other console noise; capture UI evidence.
  - Verify: focused form tests with coverage, `pnpm e2e`, typecheck, boundaries, scoped lint/format, docs/decisions gates and strict OpenSpec validation. No production API behavior change and no paid provider run.
  - Risk packs: Auth/permissions/secrets (cross-account key isolation); Concurrency/shared state/ordering (mount-time binding across account switching); Error handling/rollback/partial outputs (401 leaves B unchanged); Legacy compatibility (direct API missing-header behavior unchanged); Documentation/migration notes (D9/spec synchronization). Other packs not selected: no route shape, config, file IO, schema, resource-limit or release change.

Suggested fixture level: expanded - first-party authentication binding, cross-account secrets and shared session state; server compatibility must remain intact.
Minimal mergeable slice: 7.1 - one client component with focused unit tests and one two-account browser regression; no server change.

- [x] 7.2 Reject unusable raw provider base URLs without normalizing them (#434).
  - Use one account-domain predicate in schema and form: reject leading/trailing whitespace, control characters, literal `?`/`#`, while preserving valid raw values and the existing 2048/HTTP checks. Do not change shared env validation.
  - Replace the two domain tests that pin whitespace/query/fragment acceptance. Cover `'https://x/v1 '`, `' https://x/v1'`, `'https://x/v1\n'`, query and fragment as `AccountError('invalid-input')`; legal raw uppercase/default-port/dot-segment values still round-trip exactly.
  - PUT and POST /test route tests prove each rejected value returns 400 `invalid-input` with no repository mutation or upstream probe. Form tests prove Test and Save reject locally with a Base-URL-specific message and zero request; all prior session-binding headers remain unchanged. Owner-approved boundary: browser single-line inputs strip CR/LF before React, so form tests cover the other five classes while domain/application/PUT/POST prove raw-newline rejection; no synthetic state or paste interceptor.
  - Update OpenAPI descriptions and regenerate the byte snapshot; add a patch changeset. Do not add the optional Anthropic `/v1` hint.
  - Verify: focused domain/form/route tests RED before and GREEN after, `pnpm test:unit`, `pnpm test:integration`, `pnpm test:contract`, `pnpm verify-ui 'provider-settings'`, typecheck, boundaries, scoped lint/format, docs/decisions gates and strict OpenSpec validation. No paid provider run.
  - Risk packs: Public API (400 validation contract); Schema/field semantics (baseUrl rule); Auth/secrets (endpoint/key pairing preserved); Error handling/rollback (no mutation/probe); Legacy compatibility (valid raw values and env behavior unchanged); Documentation/migration notes (spec/OpenAPI/changeset). Other packs not selected: no config, file IO, concurrency, resource-limit or release/dependency change.

Suggested fixture level: expanded - public route validation and persisted endpoint semantics span domain, UI, API schema and legacy raw-value behavior.
Minimal mergeable slice: 7.2 - one domain predicate with route/form consumers and synchronized contract/tests; no adapter or env change.

- [x] 7.3 Guard every missing user-live configuration variable (#435).
  - Make `expect_reject --absent` repeatable while preserving every existing single-absent assertion.
  - Add three f6 real Playwright `--list` rejection cases: omit exactly one of `E2E_LIVE_USER_BASE_URL`, `E2E_LIVE_USER_API_KEY`, `E2E_LIVE_USER_MODEL`; require nonzero exit and the exact missing-variable diagnostic, and assert both supplied dedicated sentinels are absent from output.
  - Mutation proof: temporarily move configuration reads into the test body so all three new guards FAIL as phantom enforcement; restore `e2e/ai-live-user-provider.spec.ts` byte-for-byte and prove no final diff. No webServer/globalSetup/provider request or paid run.
  - Correct task 5.2 so Rehearsal evidence uses the mock walk and Missing variable evidence uses these guardrails. No production/live-spec change or changeset is required for this internal test gate.
  - Verify: focused three-case guardrail run RED before adding guards where applicable and GREEN after; all three mutation cases FAIL; final `pnpm test:guardrails`, `bash -n scripts/test-guardrails.sh`, docs/decisions and strict OpenSpec validation. Change scope is only the guardrail and fixture documentation.
  - Risk packs: Public CLI/script entry (Playwright collection guard); Auth/permissions/secrets (paid-key inputs never printed or requested); Config/project setup (three required env vars and .env isolation); Error handling (fail before server/browser/provider work); Legacy compatibility (single-absent helper and existing selectors unchanged); Documentation/migration notes (5.2 evidence correction). Other packs not selected: no file IO/product schema/concurrency/resource limit/release change beyond temporary guardrail fixtures.

Suggested fixture level: expanded - gate integrity and the only owner-paid user-provider path require collection-time failure and secrecy proof.
Minimal mergeable slice: 7.3 - three guardrail cases plus one repeatable assertion option and corrected evidence text; no runtime behavior change.

- [x] 7.4 Bound successful user-provider generation streams (#437).
  - In shared `createUserFetch`, select 8 MiB for each 2xx generation response and retain 64 KiB for non-2xx generation and all probes. Check declared and actual bytes, preserve incremental chunks below the cap and cancel the source on overflow/abort; platform responses remain untouched.
  - Replace transport and both adapters' contrary `does not cap successful SSE` tests. With injected fetch, OpenAI-compatible and Anthropic each prove an unterminated 2xx stream over 8 MiB fails through the existing fixed provider-error path, cancels the source and never invokes global/platform fallback. Preserve the normal pre-first-op retry contract; do not add a special retry suppression.
  - Prove a normal body over 64 KiB but within 8 MiB still succeeds and that a first valid op can arrive before the complete body. Declared oversize rejects before pull; existing non-2xx/probe cap+1, exact-cap, cancellation, redirect, telemetry and secret hygiene tests stay green.
  - Revise D7 and ai-provider spec, add decision 0046, update CONTEXT/TECH first-deployment prerequisites and add a patch changeset. No SSRF/quota implementation, SDK change or paid provider run.
  - Verify: focused transport + both adapter tests with touched-source coverage, RED before and GREEN after, typecheck, boundaries, scoped lint/format, docs/decisions gates and strict OpenSpec validation. Use cap+1/micro fixtures, never reproduce the reported multi-GB memory case.
  - Risk packs: Resource limits/large input (untrusted unbounded streams); Error handling/rollback (overflow/cancel/fixed failure); Concurrency/shared state (per-response counters and stream lifecycle); Auth/secrets (user endpoints and no fallback); Legacy compatibility (64 KiB error/probe, retries, platform behavior); Documentation/migration notes (D7/0046/CONTEXT/TECH/changeset). Other packs not selected: no public wire schema, config/file IO/persisted schema or dependency/release change.

Suggested fixture level: expanded - shared provider transport, streaming cancellation, resource exhaustion and deployment security invariants.
Minimal mergeable slice: 7.4 - one shared limit selection with two adapter regressions and synchronized decision/docs; no platform or SDK change.

- [x] 7.5 Correct provider-settings documentation and contract drift (#438).
  - TECH §8: distinguish platform environment keys from user ciphertext; link the generation 503 codes to §5.1 and the SSE error `source` field to OpenAPI.
  - OpenAPI: make the request body optional for both `DELETE /api/settings/provider` and `DELETE /api/maps/{id}`, preserving the JSON Content-Type requirement and canonical empty-object example; regenerate the snapshot byte-for-byte.
  - Glossary: mark the API key optional for OpenAI-compatible and required for Anthropic. Provider-settings spec: mock short-circuits before stored-key resolution/key rules and performs no read/decryption.
  - Add a patch changeset for the published contract correction. No runtime code, PRD/TECH §9/README/decision0044 or archive behavior changes.
  - Verify: `pnpm test:contract`, `pnpm docs:check`, `pnpm decisions:check`, strict OpenSpec validation, snapshot byte comparison and diff checks. Documentation-only review; no paid run.

Suggested fixture level: none - documentation, generated contract metadata and spec wording only; no runtime behavior.
Minimal mergeable slice: 7.5 - four synchronized text corrections plus regenerated OpenAPI snapshot.
