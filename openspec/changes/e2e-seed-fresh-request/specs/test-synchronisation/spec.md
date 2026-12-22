## ADDED Requirements

### Requirement: Shared e2e session requests do not reuse an idle keep-alive socket

The shared e2e helpers that send requests as the signed-in page (`seedRecords`, `readRecord` and every caller of `readRoots`) SHALL send them through one request context per call, built from the page's session and disposed afterwards. They SHALL NOT reuse a keep-alive socket of the page's request context, so a request SHALL NOT fail because the e2e server closed that idle socket as it was reused. The helpers SHALL keep their results and error messages, and the suite SHALL NOT absorb a reset with retries or longer timeouts.

#### Scenario: Read after an idle at the server's close edge

- **WHEN** a test reads a map through `readRecord` after its page's request context has been idle for the e2e server's idle-close time (about 6 s)
- **THEN** the read uses a new connection and returns the stored record without `ECONNRESET` or `socket hang up`

#### Scenario: Status error keeps its message and releases the context

- **WHEN** `seedRecords` receives a status other than 204
- **THEN** it throws `seed: status <n> for key <k>` and the request context it opened is disposed
