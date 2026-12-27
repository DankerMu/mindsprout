# database-lifecycle Specification

## Purpose

Keep local database setup and migration tests safe and meaningful across supported connection configurations, including PostgreSQL URLs without passwords.

## Requirements

### Requirement: Database setup redaction checks ignore absent credentials

The database setup integration test SHALL require complete database URLs and bootstrap secret sentinels to remain undisclosed. It SHALL additionally require a parsed URL password to remain undisclosed only when the password is nonempty; an empty password SHALL NOT become a forbidden substring or weaken checks for actual secrets.

#### Scenario: Empty password does not suppress ordinary diagnostics

- **WHEN** setup diagnostics are checked with a PostgreSQL URL whose password is empty
- **THEN** ordinary diagnostics without the complete URL or bootstrap sentinel are accepted
- **AND** output containing the complete URL or bootstrap sentinel is still rejected

#### Scenario: Nonempty password remains protected

- **WHEN** setup diagnostics are checked with a PostgreSQL URL containing a nonempty password
- **THEN** output containing the complete URL, that password or the bootstrap sentinel is rejected
- **AND** output containing none of those values is accepted

### Requirement: Development role writers coordinate across scratch databases

The local bootstrap and rollback-only migration probes SHALL share one maintenance database transaction lock during their role writes. A probe SHALL keep the lock through rollback and SHALL NOT expose unsafe privileges to other sessions.

#### Scenario: A role probe follows an active bootstrap

- **WHEN** setup is writing the application role and a probe in another database attempts either unsafe attribute
- **THEN** the probe waits before altering the role and receives migration denial 42501 after setup completes
- **AND** the probe rolls back, the original role remains safe and all temporary resources are released
