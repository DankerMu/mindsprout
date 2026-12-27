---
id: 0072
title: Coordinate rollback-only role probes with local bootstrap
kind: testing
status: implemented
date: 2026-12-27
---

## Problem

Scratch databases share PostgreSQL roles. In the controlled reproduction for #1015 a bootstrap and a migration probe in separate databases queued on the same role. After bootstrap committed, the probe failed with `XX000` before it could test the migration's permission check. Both attributes reached the expected `42501` when the bootstrap finished first.

## Decision

Local writers of the application role use the existing transaction lock in the `postgres` maintenance database through `withApplicationRoleLock`. Hold it until the target operation commits or rolls back. A probe always rolls back the role change and verifies that an independent connection sees the original privileges throughout.

## Alternatives considered

A separate PostgreSQL cluster per probe would isolate roles but add setup and teardown. Serializing all integration tests would also delay independent work. Retrying the conflict could hide a missing writer lock.

## Consequences

Migrations and unrelated tests remain parallel. A role writer can wait behind another writer even when their target databases differ. The regression observes real lock waits, verifies migration refusal and checks cleanup. Production setup remains forbidden.
