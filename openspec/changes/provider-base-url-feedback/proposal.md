# Proposal: provider-base-url-feedback

Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent (issue #441 has no suggestion; compact: one client component's feedback text and its tests, no shared entrypoint, contract or validator change)
Blast radius: a misleading form message. The shared validator, the server rules and the no-request-on-invalid-input behavior are unchanged, so a wrong edit can only mislead the user or, if the guard regressed, send an invalid body the server still rejects with 400.
Selected risk packs: Error handling / rollback / partial outputs; Legacy compatibility / examples
Evidence floor: `ProviderSettingsForm.test.tsx` covers the message, zero mutation requests and kept values for scheme-less, 2049-character and the existing whitespace/control/query/fragment inputs under both Test and Save; `pnpm verify-ui "Invalid Base URL is rejected without provider API writes"` shows the new text with zero provider API writes, the kept value and `.run/ui-evidence/provider-settings-invalid-base-url.png`; `pnpm lint`, `pnpm typecheck` and per-file coverage pass.
design.md: omitted at the compact level.

## Why

`ProviderSettingsForm` blocks Test and Save with the full shared `isValidProviderBaseUrl` rule (http/https scheme, a parseable URL, at most 2048 UTF-16 code units, no surrounding whitespace, control characters, `?` query or `#` fragment), but its message names only the last four conditions. A user who types `localhost:11434/v1` or a 2049-character URL is told the URL must not contain whitespace, a query or a fragment. The input has none of those, so the user cannot tell what to fix (#441).

## What Changes

- The Base URL rejection message states the whole rule: `Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment`.
- Component tests cover scheme-less, unparseable and over-long input under Test and Save, and the existing whitespace/control/query/fragment cases now expect the new text.
- `e2e/provider-settings.spec.ts` asserts the exact message (`BASE_URL_ERROR`) in its invalid-Base-URL walk and expects the new text.
- A patch changeset records the user-visible message change.
- Unchanged: `isValidProviderBaseUrl`, the server's `invalid-input` rules, and the rule that a rejected Test or Save sends no request and keeps every value. Considered and rejected: per-reason diagnostics from the validator, which would need a second classification interface kept in sync with the rule.

## Capabilities

### Modified Capabilities

- `provider-settings`: the settings page's Base URL rejection message names every rejection condition.

## Impact

`src/components/account/ProviderSettingsForm.tsx`, its unit test, `e2e/provider-settings.spec.ts` (the one other consumer of the message text) and a `.changeset/` entry. No API, OpenAPI, server or storage change. Refs #441, #434.
