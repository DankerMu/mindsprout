## Purpose

Let a signed-in user replace their own password: the route that verifies the current password, stores the new one and ends the account's other sessions, and the 修改密码 section of the settings page that calls it.

## ADDED Requirements

### Requirement: A signed-in user changes their own password

`POST /api/auth/password` SHALL let a signed-in user replace their own password. The body is a JSON object `{ "currentPassword": string, "newPassword": string }`.

The route SHALL apply its checks in this order, and the first check that fails SHALL give the answer:

| order | check                                                                                                    | answer when it fails                     |
| ----- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 1     | the request carries a valid session and no Session binding that differs from it (see below)              | 401 `{ "error": "unauthenticated" }`     |
| 2     | the content type is `application/json` (`account-auth` "Mutating API requests are JSON")                 | 415                                      |
| 3     | the body is at most 16384 bytes ("Password change bodies are byte-bounded")                              | 413 `{ "error": "too-large" }`           |
| 4     | the body parses as a JSON object, both members are strings, and `newPassword` is 6–256 UTF-16 code units | 400 `{ "error": "invalid-input" }`       |
| 5     | `currentPassword` verifies against the account's stored password hash                                    | 403 `{ "error": "invalid-credentials" }` |

When every check passes and the change is stored ("A password change swaps the hash and ends the account's other sessions"), the route SHALL answer 204 with no body.

Further rules:

- The route lies under `/api/auth/*`. `account-auth` "Sign-in is required except on public surfaces" lifts only the blanket session rule from that path; this route SHALL verify the session itself, as `GET /api/auth/session` does.
- Check 1 SHALL also fail when the request carries a Session binding header that differs from the session's exact username, including an empty one, as on the routes of `provider-settings`. A request without the header SHALL be judged by its session alone.
- A wrong current password SHALL answer 403, never 401.
- The 6–256 rule applies to `newPassword` only. `currentPassword` has no length rule: any string that does not verify fails check 5.
- A `newPassword` equal to the current password SHALL be accepted like any other.
- A request that fails a check SHALL change neither the password hash nor any session.

#### Scenario: Change succeeds

- **WHEN** `alice`, whose password is `old-secret`, is signed in and posts `{ "currentPassword": "old-secret", "newPassword": "new-secret" }`
- **THEN** the answer is 204 with no body
- **AND** signing in as `alice` with `new-secret` succeeds, and with `old-secret` is refused

#### Scenario: Signed-out request is refused before the content type is read

- **WHEN** a request without a valid session posts a form-encoded body to `/api/auth/password`
- **THEN** the answer is 401 `unauthenticated`, not 415

#### Scenario: Stale Session binding

- **WHEN** `bob` is signed in and a request posts his correct current password and a valid new one with a Session binding for `alice`
- **THEN** the answer is 401 `unauthenticated`, and `bob`'s password and sessions are unchanged

#### Scenario: Content type that is not JSON

- **WHEN** `alice` is signed in and posts a form-encoded body holding her correct current password and a valid new one
- **THEN** the answer is 415 and her password is unchanged

#### Scenario: New password outside the bound

- **WHEN** `alice` is signed in and posts her correct current password with a `newPassword` of 5 characters, or of 257 characters
- **THEN** each answer is 400 `invalid-input` and her password is unchanged

#### Scenario: New password at the bound

- **WHEN** `alice` is signed in and changes her password to a `newPassword` of 6 characters, then to one of 256 characters, then to `😀😀😀` (6 UTF-16 code units)
- **THEN** each answer is 204

#### Scenario: Malformed body

- **WHEN** `alice` is signed in and posts a body that is not JSON, a JSON array, an object without `currentPassword`, or an object whose `newPassword` is a number
- **THEN** each answer is 400 `invalid-input` and her password is unchanged

#### Scenario: Input is checked before the current password

- **WHEN** `alice` is signed in and posts a wrong `currentPassword` together with a `newPassword` of 5 characters
- **THEN** the answer is 400 `invalid-input`, not 403

#### Scenario: Wrong current password

- **WHEN** `alice`, whose password is `old-secret`, is signed in on two devices and posts `{ "currentPassword": "wrong-guess", "newPassword": "new-secret" }` from one of them
- **THEN** the answer is 403 `invalid-credentials`
- **AND** `old-secret` still signs her in, `new-secret` does not, and both devices stay signed in

#### Scenario: Current password shorter than six characters

- **WHEN** `bob`, whose password `pw` was set before the 6-character rule, is signed in and posts `{ "currentPassword": "pw", "newPassword": "longer-secret" }`
- **THEN** the answer is 204 and `longer-secret` signs him in

#### Scenario: New password equal to the current one

- **WHEN** `alice`, whose password is `old-secret`, is signed in on two devices and posts `{ "currentPassword": "old-secret", "newPassword": "old-secret" }` from one of them
- **THEN** the answer is 204, `old-secret` still signs her in, and the other device is signed out

### Requirement: Password change bodies are byte-bounded

`POST /api/auth/password` SHALL reject a JSON body larger than 16384 bytes with 413 `{ "error": "too-large" }`, the bound and the answer of `account-auth` "Authentication JSON bodies are byte-bounded". The limit SHALL apply to both a declared `content-length` and the actual bytes read when the declaration is absent, malformed or smaller.

Here the bound comes after the session and content-type checks ("A signed-in user changes their own password"). Rejection SHALL occur before the body is parsed, before any password is verified or hashed, and before anything is changed. A body of exactly 16384 bytes SHALL continue to check 4, and malformed UTF-8 or JSON SHALL answer 400 `invalid-input`.

#### Scenario: Declared overflow

- **WHEN** `alice` is signed in and posts a JSON request whose declared content length is 16385 bytes
- **THEN** the answer is 413 `too-large`, the body is not read, no password is verified, and her password and sessions are unchanged

#### Scenario: Streamed overflow

- **WHEN** `alice` is signed in and posts a body whose actual streamed bytes exceed 16384 without a truthful oversized declaration
- **THEN** the route stops reading at the overflow and answers 413 `too-large`, and her password and sessions are unchanged

#### Scenario: Oversized body without a session

- **WHEN** a request without a valid session posts a JSON body of 16385 bytes
- **THEN** the answer is 401 `unauthenticated`, not 413

#### Scenario: Limit and encoding compatibility

- **WHEN** `alice` is signed in and posts a body that is exactly 16384 bytes but otherwise invalid, or one that contains malformed UTF-8
- **THEN** the answer is 400 `invalid-input`, not 413, and her password is unchanged

### Requirement: A password change swaps the hash and ends the account's other sessions

A successful change SHALL, in one database transaction, replace the account's password hash with the hash of `newPassword` and delete every other session of that account. The requesting session SHALL stay valid. Sessions of other accounts SHALL NOT be touched.

The hash SHALL be replaced only if the stored hash is still the one `currentPassword` was verified against. If it changed in between, the route SHALL answer 403 `{ "error": "invalid-credentials" }` and the change SHALL replace no hash and delete no session.

If the transaction fails, neither effect SHALL remain: the old hash and every session stay.

#### Scenario: Other devices are signed out and the requesting one stays

- **WHEN** `alice` is signed in on device A and device B and changes her password from device A
- **THEN** a request from device A still authenticates as `alice`, and a request from device B answers 401
- **AND** her old password is refused at sign-in and the new one signs her in

#### Scenario: Other accounts keep their sessions

- **WHEN** `alice` and `bob` are each signed in and `alice` changes her password
- **THEN** `bob`'s session still authenticates as `bob`

#### Scenario: Admin reset between verification and the swap

- **WHEN** `alice`'s current password has been verified against her stored hash, the administrator's reset of her password completes, and the swap then runs
- **THEN** the answer is 403 `invalid-credentials`
- **AND** the temporary password of the reset signs her in and her `newPassword` does not

#### Scenario: A failed transaction changes nothing

- **WHEN** `alice` is signed in on two devices, changes her password, and the transaction fails after the hash was replaced and before it commits
- **THEN** her old password still signs her in, her `newPassword` does not, and both devices stay signed in

### Requirement: The password route is registered in the API contract

`schemas/openapi.yaml` SHALL describe `POST /api/auth/password` with its request body and its 204, 400, 401, 403, 413 and 415 answers, and the OpenAPI snapshot under `tests/contract/` SHALL include it. `smoke/api.hurl` SHALL hold an entry for the route that changes the smoke account's password and asserts 204. The key-route inventory of `constraints.yaml` SHALL list `/api/auth/password` as covered by smoke.

#### Scenario: Contract snapshot holds the route

- **WHEN** the contract test compares `schemas/openapi.yaml` with its snapshot
- **THEN** both hold `POST /api/auth/password` with the request body `{ currentPassword, newPassword }` and the answers 204, 400, 401, 403, 413 and 415, and the test passes

#### Scenario: Smoke run exercises the route

- **WHEN** the smoke run reaches its entry for `POST /api/auth/password`
- **THEN** the signed-in smoke account's change answers 204 with no body

#### Scenario: Key-route inventory lists the route

- **WHEN** the key-route inventory of `constraints.yaml` is read
- **THEN** it holds `/api/auth/password` with the status `covered by smoke/api.hurl`

### Requirement: The settings page has a 修改密码 section

`/settings` SHALL show a section headed 修改密码 below the provider form that `provider-settings` "Settings page" describes. The section SHALL hold exactly two fields, 当前密码 and 新密码, and one button, 修改密码. It SHALL hold no confirmation field.

The section is not part of the provider form. The form's rules, including its messages and its disabled state while `available` is `false`, SHALL NOT apply to the section: the section SHALL stay usable while the form is disabled. The section's messages SHALL NOT appear under the provider form.

Pressing 修改密码 SHALL do the following:

- **新密码 shorter than 6 UTF-16 code units.** The section SHALL show `密码至少 6 位` beside 新密码 and SHALL send no request.
- **Otherwise.** The section SHALL send `POST /api/auth/password` with the value of 当前密码 as `currentPassword` and the value of 新密码 as `newPassword`. The outcome decides the message:

| outcome                                             | message                                      | where it shows    |
| --------------------------------------------------- | -------------------------------------------- | ----------------- |
| 204                                                 | `密码已修改，其它设备已退出登录`             | under the section |
| 403                                                 | `当前密码不正确`                             | beside 当前密码   |
| 401                                                 | `登录已过期，请在新标签页重新登录后继续编辑` | under the section |
| any other answer, or no answer (the network failed) | `修改失败，请重试`                           | under the section |

The 401 message is the one the provider form shows for a 401 (`provider-settings` "Settings page"). As there, the page SHALL NOT navigate.

A 204 SHALL also empty both fields. Every other outcome, and the `密码至少 6 位` check, SHALL keep both field values.

The section SHALL show the message of the latest press only: a press SHALL remove the message of the press before it.

**Session binding.** The section SHALL send the Session binding with the request as the provider form's requests do (`provider-settings` "Settings page"): the value of `mindsprout_session_binding` captured once when the section mounts, in `x-mindsprout-session-binding`, present with an empty value when the cookie is absent. A later cookie change SHALL NOT change it.

#### Scenario: Section below the provider form

- **WHEN** a signed-in user opens `/settings`
- **THEN** the section 修改密码 is shown below the provider form, with the fields 当前密码 and 新密码, the button 修改密码, and no third field

#### Scenario: Successful change

- **WHEN** `alice` enters her current password in 当前密码 and `new-secret` in 新密码 and presses 修改密码, and the route answers 204
- **THEN** `密码已修改，其它设备已退出登录` is shown under the section and both fields are empty
- **AND** she is still signed in on this page

#### Scenario: New password too short

- **WHEN** a user enters `12345` in 新密码 and presses 修改密码
- **THEN** `密码至少 6 位` is shown beside 新密码, no request is sent, and both fields keep their values

#### Scenario: Wrong current password

- **WHEN** a user enters a wrong password in 当前密码 and `new-secret` in 新密码, presses 修改密码, and the route answers 403
- **THEN** `当前密码不正确` is shown beside 当前密码 and not under the section, and both fields keep their values

#### Scenario: Session expired

- **WHEN** a user fills the section and presses 修改密码, and the route answers 401
- **THEN** `登录已过期，请在新标签页重新登录后继续编辑` is shown under the section and `修改失败，请重试` is not, the page does not navigate, and both fields keep their values

#### Scenario: Any other failure

- **WHEN** the route answers 500 or 400, or the request fails on the network
- **THEN** `修改失败，请重试` is shown under the section each time, and both fields keep their values

#### Scenario: Request carries the Session binding

- **WHEN** `alice` opens `/settings`, fills the section and presses 修改密码, and another time does so after the session-binding cookie was removed before the page loaded
- **THEN** the first request carries `x-mindsprout-session-binding` with the binding of `alice` captured when the section mounted, and the second carries the header with an empty value

#### Scenario: Stale section after an account switch

- **WHEN** `alice` has `/settings` open, another tab signs in as `bob`, and the first tab's section sends a change
- **THEN** the request carries the binding of `alice`, the route answers 401, `登录已过期，请在新标签页重新登录后继续编辑` is shown under the section, and `bob`'s password is unchanged

#### Scenario: A new press replaces the earlier message

- **WHEN** the section shows `当前密码不正确`, and the user corrects 当前密码, presses 修改密码 again and the route answers 204
- **THEN** `密码已修改，其它设备已退出登录` is shown and `当前密码不正确` is not

#### Scenario: A failed press replaces the success message

- **WHEN** the section shows `密码已修改，其它设备已退出登录`, and the user fills both fields again, presses 修改密码 and the route answers 500
- **THEN** `修改失败，请重试` is shown and `密码已修改，其它设备已退出登录` is not

#### Scenario: Section works while the provider form is unavailable

- **WHEN** the server has no encryption secret, so the provider form disables every action except `清除配置`, and a user fills the section and presses 修改密码
- **THEN** the request is sent and its outcome is shown as in the table

#### Scenario: Another device is signed out

- **WHEN** `alice` is signed in in two browsers and changes her password in the section of the first
- **THEN** the first browser shows `密码已修改，其它设备已退出登录` and stays signed in
- **AND** the second browser's next load of `/` is taken to `/login?next=%2F`

### Requirement: Self-service change exists beside the admin reset

Changing one's own password through this capability SHALL be the second way a password changes. The first is the admin reset of `account-admin` "Admin password reset". That requirement's sentence "There is no other way to change a password" SHALL be read as excepting this capability; every other rule of the reset stays as written there.

- The 6–256 rule SHALL NOT be applied to a reset: the reset generates the temporary password itself.
- A reset SHALL force no change. A user who signs in with a temporary password SHALL reach the page they asked for, without a redirect to `/settings` and without a prompt to change the password.
- That user MAY change the temporary password in the 修改密码 section, giving it as 当前密码.

#### Scenario: Reset forces no change

- **WHEN** the administrator resets `alice`'s password and `alice` signs in on `/login` with the temporary password
- **THEN** she lands on `/` and her maps are listed, with no redirect to `/settings` and no prompt to change her password

#### Scenario: Temporary password replaced by the user

- **WHEN** `alice` from the previous scenario enters the temporary password in 当前密码 and `my-own-secret` in 新密码 and presses 修改密码
- **THEN** `密码已修改，其它设备已退出登录` is shown, `my-own-secret` signs her in, and the temporary password is refused

#### Scenario: Reset after a self-service change

- **WHEN** `alice` has changed her own password and the administrator then resets it
- **THEN** the reset behaves as `account-admin` "Admin password reset" defines: every session of `alice` ends, her own password is refused, and the temporary password signs her in
