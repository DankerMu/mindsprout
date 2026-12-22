## ADDED Requirements

### Requirement: The admin reset test's late session reads do not reuse an idle keep-alive socket

The account-admin test `Reset signs the user out and issues a temporary password` SHALL read `/api/admin/users` as the admin and `/api/auth/session` as each signed-in page through a request context opened for that read from the page's cookies, so neither read SHALL fail because the e2e server closed an idle keep-alive socket as it was reused. The login that writes each page's session cookie SHALL stay on the page's own request context.

#### Scenario: Session reads after the cancelled reset

- **WHEN** the test reads `/api/auth/session` for both signed-in pages after the admin cancels the reset
- **THEN** each read returns 200 on a new connection, with no `ECONNRESET` or `socket hang up`
