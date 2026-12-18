## MODIFIED Requirements

### Requirement: Admin password reset

The administrator SHALL be able to reset any account's password after confirming "重置后该用户的所有登录将失效". The confirmation SHALL be the shared confirmation dialog (`ui-foundation`), not a browser-native prompt. The dialog SHALL keep the confirmation's wording ("Password reset identifies the account") and SHALL offer the buttons 重置 and 取消. 重置 SHALL send the reset request; 取消 SHALL send none. A reset SHALL set a new random temporary password and end every session of that account. The temporary password SHALL be shown to the administrator exactly once and never stored in readable form or logged. The account's old password SHALL stop working. Resetting an account that does not exist SHALL report not found. There is no other way to change a password (decision 0023).

#### Scenario: Reset signs the user out and issues a temporary password

- **WHEN** `alice` is signed in on two devices and the administrator resets her password and confirms with 重置
- **THEN** the administrator is shown a temporary password once, both of alice's devices are treated as signed out, her old password is refused, and the temporary password signs her in

#### Scenario: Reset completes before pending sign-in issues a session

- **WHEN** sign-in has captured the old password hash, a reset completes, and the old-password verification then succeeds
- **THEN** session issuance is refused, sign-in reports invalid credentials, and no new session authenticates that account

#### Scenario: Reset follows completed session issuance

- **WHEN** session issuance completes before a concurrent password reset
- **THEN** the reset ends that session and its token no longer authenticates the account

#### Scenario: Reset interrupts registration sign-in

- **WHEN** registration has created an account and a reset changes its credential before the initial session is issued
- **THEN** registration returns no authenticated success or cookie, and the account remains with the replacement credential

#### Scenario: Cancel the reset

- **WHEN** the administrator chooses 重置密码 for `alice` and chooses 取消 in the confirmation
- **THEN** alice's password and sessions are unchanged

#### Scenario: Reset is confirmed in the shared dialog

- **WHEN** the administrator chooses 重置密码 for `alice`
- **THEN** the shared confirmation dialog opens, names `alice`, contains 重置后该用户的所有登录将失效 and offers the buttons 重置 and 取消, and no browser-native prompt appears
- **AND** no reset request is sent until 重置 is chosen

#### Scenario: Temporary password is shown once

- **WHEN** the administrator closes the dialog showing alice's temporary password and opens `/admin` again
- **THEN** the temporary password is not displayed anywhere

#### Scenario: Reset of an unknown account

- **WHEN** the reset API is called for an account id that does not exist
- **THEN** it answers 404 and nothing changes
