# test-synchronisation Specification

## Purpose

Keep unit and component tests from racing their subject: a test waits for the precondition it relies on, such as an enabled submit control or a recorded request, instead of a UI state that already holds before that precondition.

## Requirements

### Requirement: A form test waits for the submit control before it submits

A test that changes a form's fields and then activates the form's submit control SHALL wait until that control is enabled before activating it, so that a click made before the form has re-rendered from the change is not silently ignored. When the test then asserts a request the submission sends, it SHALL wait for the recorded request rather than only for a UI state that also holds before the request starts.

#### Scenario: The form re-renders late

- **WHEN** the form re-renders from the change only after the test's first query for the form has returned
- **THEN** the test waits for the submit control to be enabled, the submission sends its request, and the test asserts the recorded request

### Requirement: The provider-settings late server read does not depend on an idle keep-alive socket

The provider-settings browser test that reads `/api/settings/provider` after its page's request context has been idle for seconds SHALL read through a request context that reuses no idle keep-alive socket, so it SHALL NOT fail because the server closed or reset that idle connection at the moment it was reused. The test SHALL keep its server-state assertions, and the suite SHALL NOT absorb the failure with global retries or a longer test timeout.

#### Scenario: Provider settings read after a long idle

- **WHEN** `Save, test and clear` reads `/api/settings/provider` after its request context has been idle up to the e2e server's idle-close edge
- **THEN** the read returns `200` with `{ available: true, settings: null }` and the run has no `ECONNRESET`

### Requirement: Shared e2e session requests do not reuse an idle keep-alive socket

The shared e2e helpers that send requests as the signed-in page (`seedRecords`, `readRecord` and every caller of `readRoots`) SHALL send them through one request context per call, built from the page's session and disposed afterwards. They SHALL NOT reuse a keep-alive socket of the page's request context, so a request SHALL NOT fail because the e2e server closed that idle socket as it was reused. The helpers SHALL keep their results and error messages, and the suite SHALL NOT absorb a reset with retries or longer timeouts.

#### Scenario: Read after an idle at the server's close edge

- **WHEN** a test reads a map through `readRecord` after its page's request context has been idle for the e2e server's idle-close time (about 6 s)
- **THEN** the read uses a new connection and returns the stored record without `ECONNRESET` or `socket hang up`

#### Scenario: Status error keeps its message and releases the context

- **WHEN** `seedRecords` receives a status other than 204
- **THEN** it throws `seed: status <n> for key <k>` and the request context it opened is disposed

### Requirement: The admin reset test's late session reads do not reuse an idle keep-alive socket

The account-admin test `Reset signs the user out and issues a temporary password` SHALL read `/api/admin/users` as the admin and `/api/auth/session` as each signed-in page through a request context opened for that read from the page's cookies, so neither read SHALL fail because the e2e server closed an idle keep-alive socket as it was reused. The login that writes each page's session cookie SHALL stay on the page's own request context.

#### Scenario: Session reads after the cancelled reset

- **WHEN** the test reads `/api/auth/session` for both signed-in pages after the admin cancels the reset
- **THEN** each read returns 200 on a new connection, with no `ECONNRESET` or `socket hang up`

### Requirement: The platform live spec reads its stored chat history without an idle keep-alive socket

The platform live spec SHALL read `/api/maps/{id}/chat` after the chat turn through a request context opened for each read from the signed-in page's cookies, so the read SHALL NOT fail because the e2e server closed an idle keep-alive socket of the page's request context as it was reused. Its assertions and the poll timeout SHALL stay as they are.

#### Scenario: Stored history read after the live walk

- **WHEN** the keyless rehearsal `AI_PROVIDER=mock pnpm e2e:live` reaches the stored-history read after the chat turn
- **THEN** the read returns 200 with one completed turn, and no request reaches a real provider
