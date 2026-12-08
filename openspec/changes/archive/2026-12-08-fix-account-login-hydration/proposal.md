# Proposal

## Why

Issue #478 reproduced once in ten focused runs: the account E2E helper clicks the SSR login form before hydration, causing the intentional native fallback and a five-second `session-username` timeout. The trace shows the pre-hydration DOM, `/native-auth/login` POST, and 303 to `native=1`.

- Issue type: test bugfix
- Fixture level: compact
- Upstream suggested level: absent (agree: isolated browser-test helper; no production behavior change)
- Blast radius: account-switch E2E remains flaky or a broad helper change could break intentional native-fallback coverage
- Selected risk packs: test-evidence, invariant-state (credential-only session recovery and account isolation)
- Evidence floor: both legacy-session transitions pass ten focused repetitions; the controlled hydration and native-fallback suites stay green

## What Changes

- Make the shared helper in `e2e/account-auth.spec.ts` wait for the named login form's existing `data-hydrated="true"` boundary before filling or submitting credentials.
- Preserve the native pre-hydration fallback and all authentication assertions; do not add timeout, retry, skip, or production-code changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-auth`: define the browser sign-in evidence hydration boundary so account recovery tests cannot accidentally exercise the native fallback.

## Impact

Only account browser-test synchronization and its specification change. No runtime code, API, schema, dependency, or user-visible behavior changes.
