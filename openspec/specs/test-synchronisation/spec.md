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
