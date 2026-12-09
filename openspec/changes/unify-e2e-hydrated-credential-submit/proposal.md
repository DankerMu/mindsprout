# Proposal

## Why

Issue #525: #478 fixed one account E2E helper that clicked the SSR sign-in form before React attached its submit handler, which sends the click through the specified native fallback (`/native-auth/{login|register}`, no session) and times the test out. #217 was the same race earlier. The same unguarded shape (`goto` or reload, fill, click submit, no wait for `data-hydrated="true"`) remains at several other sites, so a slower runner can flake them the same way. `data-testid="login-ready"` is the SSR `<main>` of `CredentialsForm` and is not a hydration signal.

- Issue type: test bugfix
- Fixture level: compact
- Upstream suggested level: absent (agree: test-only helper consolidation; no runtime, API, schema or config change)
- Blast radius: a too-broad helper would make the native-fallback and pre-hydration evidence tests wait for hydration and stop proving what they prove; a too-narrow one leaves the race in place
- Selected risk packs: Concurrency / shared state / ordering; Legacy compatibility / examples
- Evidence floor: every migrated journey passes focused repetition, the native and pre-hydration suites keep their test count and pass, and full `pnpm e2e` passes

`design.md` is kept to a short surface list because the `spec-driven` schema expects it; the level stays compact. The two selected packs share names with `expanded` triggers, but those triggers concern production concurrency and legacy callers; here only the ordering inside browser tests changes.

The repository's duplicate-code gate scans `src` only and ignores spec files, so it cannot prove issue acceptance criterion 2 ("one implementation"). The grep in task 1.2 is the evidence for that criterion.

## What Changes

- Add one helper in `e2e/support/` that waits for the named credential form's existing `data-hydrated="true"` marker, then fills and submits it. It asserts nothing about the outcome, so success, 401 and redirect assertions stay with each caller.
- Route every hydrated credential submission in the E2E suite through it: the unguarded sites in `e2e/account-auth.spec.ts` and `e2e/account-admin.spec.ts`, plus the two already-guarded copies (`login()` in `e2e/account-auth.spec.ts`, `authenticate()` in `e2e/m2-acceptance.spec.ts`).
- Keep `login()` and `authenticate()` as thin wrappers that call the helper and keep their own outcome assertions.
- Leave unsynchronized, each with a one-line code comment naming why: `e2e/account-auth-native.spec.ts` (deliberate native submission), the public-form evidence that fills fields and then follows a link (no submission), and the second submission in `e2e/account-admin.spec.ts` (same already-hydrated page after a JSON 401; it refills only the password and proves the username survives a failed submission).
- The held-hydration scenarios in `e2e/smoke.spec.ts` and `e2e/m2-acceptance.spec.ts` keep their pre-release observations as they are, with no new comment: they fill nothing before release, `e2e/smoke.spec.ts` is not edited, and the M2 scenario's submission still goes through `authenticate()` and therefore the helper.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-auth`: the browser sign-in evidence requirement covers every hydrated credential submission, through one shared synchronization.

## Impact

Only E2E test code and the `account-auth` specification. No production code, API, schema, dependency or user-visible behavior changes; no changeset.
