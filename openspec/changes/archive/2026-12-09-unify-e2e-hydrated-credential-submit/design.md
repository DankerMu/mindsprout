# Design

Change surface: `e2e/support/` (one new helper), `e2e/account-auth.spec.ts`, `e2e/account-admin.spec.ts`, `e2e/m2-acceptance.spec.ts`.

Must preserve:

- Every existing assertion after each submission (URL, `app-ready`, `session-username`, expected 401, alert text). The helper adds a wait and removes none.
- `e2e/account-auth-native.spec.ts` keeps submitting before hydration (its `mode`-driven helper is not migrated); its test count is unchanged.
- The held-hydration scenarios (`holdCredentialHydration` users in `e2e/smoke.spec.ts` and `e2e/m2-acceptance.spec.ts`) still observe `data-hydrated` absent before release, including `expect(form.getByLabel('用户名')).toBeEmpty()` at `e2e/m2-acceptance.spec.ts:77`. The M2 scenario's submission keeps going through `authenticate()`, which now delegates to the helper.
- `e2e/account-admin.spec.ts:400-402`, the second submission after the expected JSON 401, stays a raw password-only refill and click: the page was not reloaded, the form is already hydrated, and refilling the username would erase the evidence that it survives a failed submission (main spec "Submission fails after early input"). It is a named exception with a code comment.
- `login()` (`e2e/account-auth.spec.ts`) and `authenticate()` (`e2e/m2-acceptance.spec.ts`) stay as thin wrappers: they call the helper and keep their outcome assertions.
- "Public form evidence does not mutate input state": the tests that fill fields and then click the 登录/注册 **link** do not submit and are not migrated.
- No added timeout, retry, `waitForTimeout`, skip, or weakened assertion.

Must add/change: one exported helper, for example `submitCredentials(page, { action, username, password })`, that locates `getByRole('form', { name: action, exact: true })`, expects `data-hydrated="true"`, fills 用户名 and 密码 inside that form, and clicks the form's submit button. The password label lookup must keep working on pages where another 密码-labelled control exists (account-admin uses `{ exact: true }` today).

Sites to migrate (line numbers at `d577bc5`): `e2e/account-auth.spec.ts` 17-19, 83-85, 327-329, 355-357, 370-372, 395-397 and the body of `login()` at 429-436; `e2e/account-admin.spec.ts` 392-395 (first submission after the reload; register `expected401` for `/api/auth/login` **before** calling the helper, because the helper clicks); the body of `authenticate()` at `e2e/m2-acceptance.spec.ts` 28-36.

Exceptions, each with a one-line comment in code: `e2e/account-auth-native.spec.ts` 38-42 (deliberate native submission), `e2e/account-auth.spec.ts` 51-53 and 64-66 (fill then follow a link, no submission), `e2e/account-admin.spec.ts` 400-402 (see Must preserve).

Seams under test: the helper is exercised only through the browser journeys; no unit test for test support code.

Required evidence: see `tasks.md`.

Non-goals: production `CredentialsForm` or `/native-auth/*` behavior; `e2e/support/session.ts` (API registration); a lint rule forbidding raw credential fills.

Review focus: no deliberate pre-hydration test now waits for hydration; no caller lost an assertion; the admin `expected401` listener is armed before the click; exactly one implementation of wait-fill-submit remains in `e2e/`.
