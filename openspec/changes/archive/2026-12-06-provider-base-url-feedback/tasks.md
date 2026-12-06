# Tasks

## 1. Base URL rejection message

- [x] 1.1 Write failing component tests first (red against the current message): for both Test and Save, `localhost:11434/v1`, the unparseable `http://localhost:99999/v1` and a 2049-code-unit `https://` URL show exactly `Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment`, send no `PUT /api/settings/provider` or `POST /api/settings/provider/test` (the initial settings GET does not count), and keep every entered value.
- [x] 1.2 Change the form's Base URL rejection text to that message, reusing the existing guard (`mutationValidationError`) and the shared `isValidProviderBaseUrl`; add no second validator.
- [x] 1.3 Update the existing whitespace/control/query/fragment cases to expect the new text, keeping their zero-request and kept-value assertions.
- [x] 1.4 Update `e2e/provider-settings.spec.ts` `BASE_URL_ERROR` to the new text; its walk (Save with `'https://x/v1 '`) keeps asserting zero provider API writes and the kept Base URL value.
- [x] 1.5 Add a patch `.changeset/` entry describing the clearer Base URL message.
- [x] 1.6 Verify: `pnpm exec vitest run src/components/account/ProviderSettingsForm.test.tsx`, `pnpm lint`, `pnpm typecheck`, `pnpm fmt:check`, and per-file coverage for `ProviderSettingsForm.tsx` stays at or above 90% (`pnpm test:unit`), and `pnpm verify-ui "Invalid Base URL is rejected without provider API writes"` passes: the alert shows the new text, `providerRequests` is `[]`, the Base URL value is kept, and `.run/ui-evidence/provider-settings-invalid-base-url.png` is written.

## Risk packs

- Error handling / rollback / partial outputs — selected: a rejected Test or Save must not send a request or drop input. Mapped to 1.1 and 1.3 (zero mutation requests, values kept).
- Legacy compatibility / examples — selected: the existing raw-URL cases and the Anthropic-key message keep their behavior. Mapped to 1.3, 1.4 (the e2e walk at `e2e/provider-settings.spec.ts` 'Invalid Base URL is rejected without provider API writes' keeps zero provider API writes and the kept value) and the unchanged Anthropic-key tests.
- Public API / CLI / script entry; Config / project setup; File IO / path safety; Schema / columns / units / field names; Auth / permissions / secrets; Concurrency / shared state / ordering; Resource limits / large input; Release / packaging; Documentation / migration notes — not selected: no route, contract, config, file, schema, auth, state, input-size or dependency change. The 2048 limit is only exercised, not changed. The message text appears only in the component, its unit test and `e2e/provider-settings.spec.ts` (all covered by 1.2–1.4), not in docs or specs; the user-visible change is recorded by the changeset in 1.5.
