## ADDED Requirements

### Requirement: The provider-settings late server read does not depend on an idle keep-alive socket

The provider-settings browser test that reads `/api/settings/provider` after its page's request context has been idle for seconds SHALL read through a request context that reuses no idle keep-alive socket, so it SHALL NOT fail because the server closed or reset that idle connection at the moment it was reused. The test SHALL keep its server-state assertions, and the suite SHALL NOT absorb the failure with global retries or a longer test timeout.

#### Scenario: Provider settings read after a long idle

- **WHEN** `Save, test and clear` reads `/api/settings/provider` after its request context has been idle up to the e2e server's idle-close edge
- **THEN** the read returns `200` with `{ available: true, settings: null }` and the run has no `ECONNRESET`
