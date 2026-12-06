# Proposal

## Why

PRD §8 M3.5 is "本地 Ollama 可用，用户可自填提供方". M3 shipped one platform provider chosen by server environment, so a user cannot bring their own key, endpoint or local model. The provider adapters, the Generate protocol and the editor flow are already built, so this milestone only has to choose a provider per user.

The owner's Stage 1 grill (2026-12-03) fixed the shape:

- A user configures at most one provider: a protocol (Anthropic-native or OpenAI-compatible), a base URL, an API key and one model. There are no model lists, no per-task models and no JSON-mode channel; only tool-calling models are supported.
- Any http(s) base URL is accepted. Guarding server-side requests to user URLs (SSRF) becomes a hard prerequisite of the first deployment, alongside quota.
- A user's configuration always wins, and its failures are shown, never hidden by a fallback to the platform provider.
- Verification servers stay mock-only, whatever users have configured.
- Live acceptance uses a DeepSeek key entered as a user configuration over the OpenAI-compatible protocol. No Claude model is tested. Ollama is documented as compatible but not live-tested.
- The generation time limit becomes 120 s for every provider.

## What Changes

- **Provider settings storage (new, `account` context).**
  - Migration `0002` adds `user_providers`: one row per user under forced RLS.
  - The API key is stored only as AES-256-GCM ciphertext bound to the user id. The cipher key comes from `PROVIDER_KEY_ENCRYPTION_SECRET`.
  - Without that variable the feature is unavailable: settings cannot be saved or tested.
    - A user with no stored configuration generates with the platform provider, as in M3.
    - A user with a stored configuration gets 503 `provider-settings-unavailable` and no fallback.
  - A malformed value fails at load.
- **Settings API (new routes).** `GET`, `PUT` and `DELETE /api/settings/provider` read, save and clear the signed-in user's configuration.
  - A saved key is never returned: responses carry only `hasKey`.
  - On save, a blank key keeps the stored key only while the protocol and base URL are unchanged (owner-ratified 2026-12-03).
  - Request bodies are capped at 8 KiB.
- **Test connection (new route).** `POST /api/settings/provider/test` sends one minimal chat request (`max_tokens` 1) with the form's values. It has a 15 s limit and no retry, and answers `ok`, `auth-failed`, `unreachable`, `timeout` or `http-error` with the status code. It never returns a response body.
- **Per-user provider resolution (modified `ai-provider`).** Each generation resolves its provider in this order:
  1. `AI_PROVIDER=mock` forces the mock for everyone.
  2. Otherwise the user's saved configuration is used.
  3. Otherwise the platform provider is used.
  4. Otherwise generation answers 503 `ai-unavailable`.
  - A saved configuration that cannot be decrypted answers 503 `provider-settings-unavailable`.
  - Both protocols reuse the existing adapters. The OpenAI-compatible key becomes optional, for Ollama.
- **Online Ollama (decided).** A deployed MindSprout will not connect to a user's local Ollama; that works only in a self-hosted deployment.
- **Generation time limit (modified `ai-provider`).** The limit goes from 30 s to 120 s for every provider (decision 0045).
- **Generate API (modified `ai-generate-api`).** It gains the new 503 code and a `source` (`platform` or `user`) on stream error events.
- **Editor (modified `topic-generation`).** It shows a fixed notice for `provider-settings-unavailable`. Failures from a user's configuration get a suffix that points to the settings page.
- **Settings page (new).** `/settings` has a protocol choice, base URL, key, model, Test, Save and Clear. An Ollama hint gives `http://localhost:11434/v1` and says the key may be left blank. The account menu links to it.
- **Live acceptance (modified `ai-live-acceptance`).**
  - A user-provider live mode starts the e2e server with no platform provider and a random per-run encryption secret.
  - Its spec fills the settings page from local environment variables, tests the connection, saves, generates once, and clears the configuration.
  - The platform live spec drops its never-run Claude-model scenario (owner decision).
  - The paid-key rule sources (AGENTS, CONTEXT, decision 0002, `constraints.yaml`) name both live commands.
- **Documentation.**
  - CONTEXT: the SSRF prerequisite, and the ai/account integration through the composition root.
  - TECH §3, §5, §8, §9 and §10. The JSON channel, router and per-task models are deferred beyond M3.5.
  - PRD §8 M3.5 acceptance wording (PRD 0.5).
  - README Known Limitations.
  - Glossary: **Provider settings**.
  - Decision 0044 (provider settings). It also partially supersedes 0002 (JSON channel and router deferred) and amends 0039 (a second live exception).
  - Decision 0045 (120 s limit).

## Capabilities

### New Capabilities

- `provider-settings`: storage, encryption and validation of a user's provider configuration, the settings HTTP API, the connection test, and the `/settings` page.

### Modified Capabilities

- `ai-provider`: per-user provider resolution with mock override and no fallback; the optional OpenAI-compatible key; the 120 s time limit.
- `ai-generate-api`: 503 `ai-unavailable` only when neither the platform nor the user is configured; 503 `provider-settings-unavailable`; the `source` field on stream error events.
- `topic-generation`: the notice for `provider-settings-unavailable`, and the settings hint on failures from a user configuration.
- `ai-live-acceptance`: the user-provider live mode and its spec, and the platform live spec without the Claude scenario. Default verification stays mock-only with user configurations present.

## Impact

- **Code:**
  - `db/migrations/0002_user_providers.sql`
  - `src/contexts/account/{domain,application,infrastructure}` (settings, cipher, store)
  - `src/shared/env.ts`
  - `src/contexts/ai/infrastructure/providers/*` (connection probe, optional key)
  - `src/contexts/ai/application/generate.ts`
  - `src/app/server/{ai-services,account-services}.ts`
  - `src/app/api/settings/provider/**`
  - `src/app/api/ai/generate/route.ts`
  - `src/contexts/map/infrastructure/ai/http-generate-source.ts` and the generation notices
  - `src/app/settings/`
  - `src/components/account/*`
  - `scripts/e2e-server.mjs`, `playwright.config.ts`
  - `e2e/*`
- **Contracts:** `schemas/openapi.yaml` (new paths, a new 503 code, the `source` field on error events) and `smoke/api.hurl`. The new routes and `/settings` are added to `constraints.yaml` `key_api_routes` / `key_ui_paths`.
- **Critical paths:**
  - `db/migrations/` and `src/contexts/account/`: full cross-review plus real-database integration evidence.
  - `src/app/api/` and `src/app/server/`.
  - `src/contexts/ai/infrastructure/providers/`.
  - `constraints.yaml` and `scripts/e2e-server.mjs` (guardrails).
- **Dependencies:** none new; `node:crypto` provides AES-GCM.
- **Deployment:** none. M3.5 stays local-only. Quota (M4) and SSRF protection are both prerequisites of the first deployment.

## Issue #376 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: production environment config and a new shared schema)
Blast radius: invalid values can prevent environment loading; unsafe diagnostics can expose key material
Selected risk packs: Public API / CLI / script entry; Config / project setup; Schema / columns / units / field names; Auth / permissions / secrets; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: `src/shared/env.test.ts` covers malformed and valid secrets, verbatim `.env.example`, shared URL validation, and existing environment behavior

## Issue #377 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: account Critical Path and owner-bound encryption)
Blast radius: weak authentication or parsing can expose plaintext keys or decrypt them for the wrong user
Selected risk packs: Public API / CLI / script entry; Schema / columns / units / field names; Auth / permissions / secrets; Resource limits / large input / discovery; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: cipher unit tests cover round trips, fresh IVs, all failure classes and plaintext non-disclosure; existing crypto tests and real-Postgres integration tests stay green

## Issue #378 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: migration and RLS Critical Path)
Blast radius: a policy or grant error can expose another user's provider ciphertext or block all settings persistence
Selected risk packs: Schema / columns / units / field names; Auth / permissions / secrets; Concurrency / shared state / ordering; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: real-Postgres `pnpm test:integration` runs `provider-settings-schema.test.ts`, `db-migrate.test.ts` and existing integration coverage for schema, RLS, grants, cascade, ordering, rollback and compatibility; `pnpm docs:check` covers TECH §3

## Issue #379 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: shared generation entrypoint and timing behavior; no Critical Path edit)
Blast radius: timer drift can abort slow local models early or hold paid platform calls longer than intended
Selected risk packs: Concurrency / shared state / ordering; Resource limits / large input / discovery; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: `generate.test.ts` fake timers prove 120 s abort/not-before and 60 s success; `pnpm decisions:check`, `pnpm docs:check` and a stale-30-second documentation grep pass

## Issue #380 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: provider adapter Critical Path and credential-header handling)
Blast radius: an optional-key error can send an unintended credential, break keyed providers, or prevent local keyless generation
Selected risk packs: Public API / CLI / script entry; Auth / permissions / secrets; Concurrency / shared state / ordering; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: injected-transport unit tests prove no Authorization header on any keyless turn and unchanged keyed behavior; the same shared provider contract suite runs with and without a key; `pnpm docs:check` covers TECH §5.3

## Issue #381 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: provider Critical Path, external request and credential handling)
Blast radius: incorrect probing can leak a key/response body, issue extra billed requests, or misreport a usable configuration
Selected risk packs: Public API / CLI / script entry; Schema / columns / units / field names; Auth / permissions / secrets; Concurrency / shared state / ordering; Resource limits / large input / discovery; Legacy compatibility / examples; Error handling / rollback / partial outputs
Evidence floor: injected-transport unit tests cover exact Claude request, every result mapping, body non-disclosure and fake-timer 15 s abort; existing Claude generation tests stay green

## Issue #382 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: shared client stream/error contract and legacy notice behavior; no Critical Path edit)
Blast radius: incorrect mapping can hide a user-configuration failure, disable the topic form, mutate a map after failure, or expose provider diagnostics
Selected risk packs: Public API / CLI / script entry; Schema / columns / units / field names; Legacy compatibility / examples; Error handling / rollback / partial outputs
Evidence floor: HTTP-source, generation-notice and all editor-store unit tests prove the new 503 split, optional source propagation, fixed user-source suffix, unchanged no-source/platform/AI-unavailable behavior, unchanged map/undo and a reusable topic form; coverage includes every touched map source file

## Issue #385 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: account Critical Path, secret handling and persisted-configuration mutation rule)
Blast radius: a validation or save-rule error can retain a key for the wrong endpoint, drop a key unexpectedly, expose plaintext/ciphertext, or mutate settings after rejection
Selected risk packs: Schema / columns / units / field names; Auth / permissions / secrets; Concurrency / shared state / ordering; Resource limits / large input / discovery; Legacy compatibility / examples; Error handling / rollback / partial outputs
Evidence floor: paired domain/application unit tests with in-memory repository/cipher fakes cover strict bounds, every key-retention/drop/replacement branch, untouched storage on rejection and key/ciphertext-free results; real-Postgres `pnpm test:integration` is attached as Critical-Path evidence; every touched production file is in coverage

## Issue #386 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: account Critical Path, plaintext decryption and fail-closed provider resolution)
Blast radius: incorrect resolution can expose or cache plaintext, fall back after a user-key failure, send a stored key to a changed endpoint, or treat missing cipher state as a usable configuration
Selected risk packs: Auth / permissions / secrets; Schema / columns / units / field names; Legacy compatibility / examples; Error handling / rollback / partial outputs
Evidence floor: existing paired application tests extend over repository/cipher fakes for none/keyless/decrypted/unavailable, exact raw input preservation, same-endpoint decryption, changed-endpoint blank-key no-key and new-key verbatim/no-old-decrypt behavior, malformed-vs-post-selection invalid-input without save/decrypt, and per-call plaintext lifetime. Cipher fakes assert `decrypt(storedCiphertext, requestedUserId)` for both resolvers; selected-ciphertext `SecretCipherError` yields literal unavailable while unexpected cipher/repository errors propagate unchanged. No-resolver-logging inspection or captured-log assertions cover supplied key, decrypted key, ciphertext and raw base URL. Real-Postgres `pnpm test:integration`, application coverage and `pnpm dead-code` pass

## Issue #387 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: account/db Critical Path; issue body's upsert-only wording is superseded by reviewed D2 atomic-mutation and per-user-lock contract)
Blast radius: incorrect transaction order or locking can expose another user's ciphertext, resurrect cleared/replaced keys, lose concurrent updates, or persist plaintext
Selected risk packs: Schema / columns / units / field names; Auth / permissions / secrets; Concurrency / shared state / ordering; Error handling / rollback / partial outputs; Legacy compatibility / examples
Evidence floor: paired mocked-SQL unit tests prove every statement/order/parameter, mutation rollback and ≥90% coverage; real-Postgres integration proves CRUD, two-user/no-identity RLS, real-cipher substrings, idempotent clear and four two-connection race orderings; full `pnpm test:integration`, `pnpm dead-code`, typecheck, boundaries and static gates pass

## Issue #388 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: `src/app/server/` Critical Path joining the secret, RLS store and one-request plaintext resolvers)
Blast radius: incorrect lifecycle or user binding can construct the wrong cipher, share plaintext/settings across users, bypass unavailable behavior, or mutate settings after invalid input
Selected risk packs: Public API / shared composition entrypoint; Auth / permissions / secrets; Concurrency / shared state / ordering; Error handling / rollback / partial outputs; Legacy compatibility / examples
Evidence floor: paired `account-services` unit tests run the real five use cases over store/cipher fakes for both secret states; prove full D4 invalid-input-before-unavailable behavior (including no-row/changed-endpoint keyless Anthropic), literal-preserving save discrimination, none/keyed/keyless resolution, no-cipher test resolution, exact same-user wiring, one decoded pool/store/cipher, and interleaved/no-cache behavior with ambient secret cleared; touched-file coverage, typecheck, boundaries, dead-code, lint/format, docs and OpenSpec checks pass

## Issue #389 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: provider Critical Path, external request, optional credential and fixed-deadline behavior)
Blast radius: an incorrect probe can leak a key on redirect, expose response detail, hang after a stalled body, issue extra billed requests, or misreport configuration usability
Selected risk packs: Public API / shared probe entrypoint; Auth / permissions / secrets; Concurrency / shared state / ordering; Resource limits / timeout / retry; Legacy compatibility / examples; Error handling / rollback / partial outputs
Evidence floor: real-SDK injected-transport tests cover exact ping/max_tokens and keyed/keyless headers for OpenAI, observed manual redirects over injected and stubbed-global default transports, valid 200/201 and malformed-200 precedence, every sibling status/rejection/cancellation/15-second outcome, no telemetry/log/detail leaks or timer/listener leaks; a paired neutral status-mapper test and mechanical Claude migration preserve canonicality; 64 KiB Content-Length/chunked response caps cancel discarded bodies and preserve 200-unreachable/non-200-status outcomes with cap+1 fixtures; mock resolves ok with zero fetch; OpenAI generation keeps default redirect behavior and existing Claude/OpenAI/mock suites plus touched-file coverage/static gates pass

## Issue #390 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: `src/app/server/` Critical Path controlling provider selection, billing and plaintext lifetime)
Blast radius: incorrect resolution/cache order can call a paid platform after a user failure, decrypt during mock verification, cache plaintext across requests, or log keys/base URLs
Selected risk packs: Public API / shared composition entrypoint; Auth / permissions / secrets; Concurrency / shared state / ordering; Error handling / no-fallback / partial outputs; Legacy compatibility / examples / docs
Evidence floor: mocked-resolver/adapter unit tests prove every named resolution scenario with exact factory/cache calls, fresh user versus cached platform services, optional-key translation, source-only spy logging, and Anthropic/undefined warm-cache-to-mock transitions; real-SDK user generation/probe tests prove ambient-header isolation, manual redirect/no second origin, `opentelemetry.ignore` with actual FetchInstrumentation, 64 KiB declared/streamed response caps and fixed errors while platform behavior stays compatible; generate tests cover default-platform and explicit-user source without route edits; existing route/AI composition/generation suites, touched-file coverage, exact multi-model-per-user/non-tool-model/M4-Grow revival predicates in TECH, docs and static gates pass

## Issue #391 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: shared AI composition controls the mock-only verification guarantee)
Blast radius: selecting the wrong probe can contact a real provider during default verification, send credentials to the wrong protocol adapter, or bypass the mock-only guarantee
Selected risk packs: Public API / shared composition entrypoint; Auth / permissions / secrets; Concurrency / shared state / ordering; Error handling / no-fallback / partial outputs; Legacy compatibility / examples
Evidence floor: paired `ai-services` tests with probe-factory sentinels prove mock returns without config validation or vendor construction, each non-mock protocol receives exact model/key/baseURL options with optional-field omission even when platform and config protocols differ, and no generation/account/network path runs; missing Anthropic apiKey and OpenAI-compatible baseURL throw synchronously with their field names before any vendor factory or other side effect, while the same incomplete configs under mock short-circuit; existing AI composition and all three probe suites, touched-file coverage, typecheck, boundaries, dead-code, lint/format, docs and OpenSpec checks pass

## Issue #392 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: new authenticated public API and gate-registry Critical Paths)
Blast radius: incorrect check order or response mapping can expose settings/key material, allow unauthorized read/clear, fail closed without the secret, or publish a route without its contract and verification
Selected risk packs: Public API / shared route entrypoint; Auth / permissions / secrets; Error handling / rollback / partial outputs; Config / project setup / gate integrity; Legacy compatibility / examples / docs
Evidence floor: real-handler paired tests prove GET exact available/null/keyless-safe views with and without secret, session and binding denial, DELETE JSON-before-session 415/401 and idempotent clear without secret, no body/cipher/resolver work, no key material, safe logged 500s and ≥90% route coverage; byte-identical OpenAPI snapshot and `pnpm test:contract`, signed-out dev smoke 401/415, `/api/settings/provider` constraints registration, TECH §8, `pnpm test:guardrails`, touched-file/static gates and later full CI pass; no PUT/test/generate/page or paid-provider behavior

## Issue #395 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: authenticated generation public API, per-user secrets, source-tagged stream contract and legacy-cache cutover)
Blast radius: incorrect resolution or cache retirement can bill/fall back to a platform after user failure, decrypt during mock verification, cache plaintext, misattribute provider errors, or break existing generation consumers
Selected risk packs: Public API / stream contract; Auth / permissions / secrets; Concurrency / shared state / cache ordering; Error handling / no-fallback / partial outputs; Legacy compatibility / OpenAPI / examples
Evidence floor: real-handler+real-generate+real-mock tests prove invalid-body-first, both 503 codes without provider work, user service without platform, platform/user partial-output source and unchanged op/done/cancellation/stateless behavior; legacy env mapping/validation/idFactory/mock pacing/platform+undefined cache/invalid-env recovery and warm-mock tests migrate to aiServiceFor with fresh-user semantics and no legacy references; route+composition+generate coverage, OpenAPI both-503/source schema and identical snapshot, unchanged real smoke, patch changeset, dead-code/boundaries/docs/static gates pass without paid calls

## Issue #393 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: authenticated key-bearing public write route and shared body-reader consumer)
Blast radius: incorrect check order or save mapping can persist the wrong endpoint/key pair, expose key material, buffer oversized input, bypass no-secret/validation semantics, or clear/fallback unexpectedly
Selected risk packs: Public API / authenticated write route; Auth / permissions / secrets; Resource limits / large input; Error handling / validation / partial outputs; Legacy compatibility / OpenAPI / docs
Evidence floor: real-handler tests prove save/read-back exact safe view, no-secret valid 503 versus invalid 400, full 415→401→413→400→503 order, declared and streamed 8192/8193 boundaries with no composition/provider work, no key response/log and safe 500s; closed OpenAPI input/all statuses and identical snapshot, signed-out PUT 401/415 smoke, existing key-route registration without duplicate, TECH/changeset, guardrails, touched-file coverage and static gates pass without changing reader/application internals.

## Issue #394 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: authenticated key-bearing connection-test route, outbound probe and constraints)
Selected risk packs: Public API / authenticated outbound request; Auth / permissions / secrets; Resource limits / timeout / abort; Validation / error precedence; Logging / sensitive-data hygiene; OpenAPI / docs / constraints
Evidence floor: real-handler tests prove 415→401→413→400 precedence, declared/streamed 8192 validation versus 8193 no-work overflow, schema-invalid and resolver-only Anthropic 400 before no-secret mapping, real no-network mock probe with/without secret and zero account/decrypt work, non-mock no-secret before decrypt-unavailable, same-endpoint stored-key and changed-endpoint keyless behavior, one check per exact closed result with event/protocol/result and status only for http-error, no save, and safe exact 500/logFailure for session/body-read/env/composition/resolver/factory/check failures without key/base-URL/body/message/cause disclosure; OpenAPI closed result union/all statuses and identical snapshot, signed-out smoke, constraints/TECH/changeset/guardrails and touched-file coverage/static gates pass without changing probe or key-rule internals.

## Issue #383 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: shared settings UI state, secrets and request failure semantics)
Blast radius: stale stored-key placeholders or incorrect request/failure state can discard a stored key, send the wrong endpoint credentials, misrepresent the active source, or navigate away from unsaved input
Selected risk packs: UI state / async races; Secrets / key-field hygiene; Validation / error mapping; Legacy compatibility / fixed texts and API contracts
Evidence floor: callable-boundary behavioral RED before implementation; jsdom fake-fetch tests prove single StrictMode load, raw values/no key prefill, dynamic same-endpoint keep rule, local Anthropic Test/Save rejection, five test results, save/clear source and confirmations, unavailable Clear-only state, every failure mapping with values/no navigation, pending/unmount safety and ≥90% per-file coverage; no page/routes/e2e changes.

## Issue #396 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: newly reachable authenticated settings UI plus key-route inventory)
Blast radius: missing auth/navigation registration can expose or strand the settings form, break account navigation, or publish an unwalked UI route
Selected risk packs: UI integration / navigation; Auth / session visibility; Verification inventory / constraints; Fixed text / API compatibility
Evidence floor: SessionMenu admin+non-admin link unit RED/GREEN; authenticated `/settings` e2e 404 RED then `pnpm verify-ui "settings"` GREEN with heading/back/form/menu assertions, `.run/ui-evidence/settings.png` and zero console errors; constraints entry, patch changeset, guardrails and static checks pass without proxy/form/routes/e2e-server changes.

## Issue #397 slice triage

Issue type: test
Fixture level: expanded
Upstream suggested level: expanded (agree: e2e-server gate integrity plus full page/route/store/cipher/composition proof)
Blast radius: incorrect secret scoping or weak mock-override proof can make default verification depend on developer secrets, call a real endpoint, or falsely claim user settings work end to end
Selected risk packs: Gate integrity / e2e server; Secrets / isolated persistence; Mock override / no real provider; Browser evidence / exact scenario order
Evidence floor: process-empty-secret targeted RED unavailable then GREEN after fixed default override; two real browser walks prove ordered Test→Save→Generate→Clear with settings:null and unroutable-config Test/`连接成功` + 17-node mock generation/no notice; screenshots and zero browser noise; full `pnpm e2e` zero skipped/no live specs and guardrails pass without live-mode or production changes.

## Issue #398 slice triage

Issue type: feature
Fixture level: expanded
Upstream suggested level: expanded (agree: live-server gate integrity and the environment path that can spend a real key)
Blast radius: incorrect mode/env capture can inject `.env` mock or provider into user acceptance, leak or reuse encryption secrets, start live work under CI, or weaken the existing platform-live guarantee
Selected risk packs: Gate integrity / CI refusal; Secrets / CSPRNG and non-logging; Process environment / .env precedence; Verification fixtures / residue
Evidence floor: discriminating guardrail fixtures RED before server change then GREEN prove both live-mode and unrecognized-`0` CI refusals before child work, default fixed secret, user-mode present-empty/process provider capture before `.env` with process mock paired to non-default live secret, platform process precedence, and canonical padded-base64 random 32-byte secrets differing per run for both modes; separate secret artifacts and path-only comparators emit no values or residue, while default/platform regression controls stay green; no spec/collection/package/rule-source/real-key changes.

## Issue #399 slice triage

Issue type: test
Fixture level: expanded
Upstream suggested level: expanded (agree: live collection and paid-key rules are gate-integrity surfaces)
Blast radius: a collection or cleanup error can bill an unintended provider, expose configuration values, leave credentials stored, or let documentation authorize an unbounded live path
Selected risk packs: Gate integrity / collection and CI refusal; Secrets / non-logging and cleanup; Browser evidence / depth and notices; Cost / bounded attempts; Rule-source parity
Evidence floor: default collects neither live spec with zero skips, `1` collects only the platform spec, `user` collects only the user spec, and process-only opt-in prevents `.env` activating either mode; each missing base URL/key/model fails before browser/provider requests and names its variable, with none of the three values in output or retained artifacts; mock rehearsal proves OpenAI-compatible Test/`连接成功`→Save→one fixed-topic generation on a new map, no runner retry/repeat or extra generation and only the normal single pre-first-op retry, at least one depth-2 node/none deeper/no notice, first-node/completion timings without thresholds, and Clear/`settings:null`; no-key/static evidence pins the real-run first-level non-mock assertion and rehearsal bypass, and a forced post-save failure rehearsal proves finally Clear plus `settings:null`; guardrails and static checks enumerate AGENTS daily commands/Verification Matrix/Important Note 5/Critical Paths/agent rules, CONTEXT Forbidden Logic, decision 0002 Consequences and the constraints verification entry, requiring both commands and exact run sizes (platform one generation; user one connection Test plus one generation) without a real key.
Owner acceptance: AGENTS.md edits explicitly accepted by the owner before implementation.
Scope: exclude server-mode/5.1 changes, owner-run/5.3 evidence, decision 0044 text and platform-spec changes; existing CI refusal is a regression control, not new 5.2 work.
