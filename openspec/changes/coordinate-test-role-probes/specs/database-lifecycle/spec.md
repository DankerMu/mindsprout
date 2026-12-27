## ADDED Requirements

### Requirement: Development role writers coordinate across scratch databases

The local bootstrap and rollback-only migration probes SHALL share one maintenance database transaction lock during their role writes. A probe SHALL keep the lock through rollback and SHALL NOT expose unsafe privileges to other sessions.

#### Scenario: A role probe follows an active bootstrap

- **WHEN** setup is writing the application role and a probe in another database attempts either unsafe attribute
- **THEN** the probe waits before altering the role and receives migration denial 42501 after setup completes
- **AND** the probe rolls back, the original role remains safe and all temporary resources are released
