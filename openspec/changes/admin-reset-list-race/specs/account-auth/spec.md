# account-auth Specification Delta

## ADDED Requirements

### Requirement: Browser admin-reset expiry evidence waits for the loaded user list

Browser tests that revoke the session to prove an admin action's expiry handling SHALL first wait until the admin user list has loaded and shows the action's control. Under development StrictMode that is the list's last, uncancelled load. They SHALL NOT revoke the session as soon as the signed-in username is visible. The expiry evidence SHALL remain the action request's own 401, followed by a fresh `/login?next=%2Fadmin` document, with no undeclared console noise.

#### Scenario: Slow admin list before revocation

- **WHEN** the admin user list loads after the signed-in username is already visible, and the test revokes the session and then clicks the reset control
- **THEN** the session is revoked only after the reset control is enabled, the reset request returns 401, and the page lands on `/login?next=%2Fadmin`
