# Design

## Context

Scratch databases share one role. Bootstrap already obtains a transaction-scoped advisory lock in the postgres maintenance database.

## Goals / Non-Goals

Serialize the role mutation only. Preserve parallel tests, independent migrations, the development-only guard, role SQL, grants, logging and connection targeting. No deployment or product changes.

## Decisions

- Reuse a single lock helper for setup and both unsafe-attribute probes. Keep the maintenance transaction open until the target commits or rolls back, including error paths.
- Exercise the real operations with a held catalog row and tagged backends. Synchronize on observed waits. Keep the existing two-bootstrap test and all visibility checks.

## Risks / Trade-offs

Other tests can have active bootstraps. Observe only tagged sessions and release the barrier in failure paths. A missing lock, a scope ending before rollback or an unclosed connection invalidates the fix.
