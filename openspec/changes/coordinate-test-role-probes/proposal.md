# Coordinate local role probes

## Why

An isolated role probe can race a bootstrap in another database because both update a shared PostgreSQL role. Three controlled races produced XX000. The solo and sequential controls passed.

## What Changes

Share the existing maintenance database lock and prove the probe still rolls back.

## Capabilities

### Modified Capabilities

- `database-lifecycle` coordinates local role setup and rollback-only probes.

## Impact

- Issue type: bugfix (#1015)
- Fixture level: expanded
- Upstream suggested level: absent. Shared privilege state crosses database boundaries.
- Blast radius: developer bootstrap and integration tests
- Selected risk packs: script compatibility, permissions, concurrency, errors and cleanup
- Evidence floor: controlled red and green PostgreSQL tests, repeated integration suite and hosted layer 3
