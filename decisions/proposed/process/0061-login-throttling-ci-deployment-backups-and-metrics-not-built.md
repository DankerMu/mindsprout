---
id: 0061
title: Login throttling, CI deployment, scheduled backups and metrics are not built
kind: process
status: proposed
date: 2026-12-12
---

# Login throttling, CI deployment, scheduled backups and metrics are not built

## Problem

Several controls wait for a deployment. [Decision 0023](../../implemented/architecture/0023-self-hosted-accounts-on-postgres-rls.md) defers login throttling to "before the first public deployment". The environment tiers deploy staging "via CI". The recorded metrics downgrade (`constraints.yaml`) is "deferred until a deployment target exists". M6 deploys to two environments ([decision 0058](../architecture/0058-deployment-by-offline-bundle.md)): production on the company intranet, and the acceptance server, which has a public address. In the Stage 1 grill (2026-12-11) the owner decided that login throttling is not built.

## Decision

These are not built, each with the condition that revives it:

| Not built                                                       | Revive when                                                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Login throttling                                                | the app is reachable from the internet                                                          |
| CI deployment: a deploy-on-merge pipeline, an image build in CI | manual deployments become a burden, or a deployment is blocked by a build that rotted unnoticed |
| Scheduled or off-site backups                                   | after a data incident, or when the data is worth it                                             |
| Metrics (under the default below)                               | a deployment has a problem its logs cannot explain                                              |

- **Login throttling.** Production's users are colleagues on the intranet. The acceptance server has a public address but is not reachable from the internet while the loopback rule holds ([decision 0059](0059-agent-deployment-authorisation-and-secrets-file.md)): its stack listens on loopback and is reached through an SSH tunnel. Login throttling there rests on that rule.
- **CI deployment.** Every deployment is manual: built and bundled on the development machine, deployed by the bundle commands. Production has no internet access and no machine with the repository reaches it.
- **Scheduled or off-site backups.** The only backup is the dump that precedes every deployment that migrates, kept on the server, the newest 5 retained.
- **Metrics.** The deployment target the downgrade waited for now exists, and under the default below metrics stay not built. Logging (`pino`) and tracing (OpenTelemetry) stay as they are.
- **Amends decision 0023 for login throttling only**: its deferral "before the first public deployment" is replaced by the revive condition above. Its other deferrals (OAuth, changing a password, the first-admin flow) are not this record's: `m6-export-and-history`'s accounts record closes them.

## Alternatives considered

- **Login throttling before the first deployment, as decision 0023 defers it:** rejected by the owner (2026-12-11).
- **A deploy-on-merge pipeline or an image build in CI:** not built; production has no internet access, and the revive condition is above.
- **Scheduled or off-site backups:** not built, by the owner's decision.
- **Metrics now that a deployment target exists:** not built under the default; the revive condition is above.

## Consequences

- Login and registration have no rate limit or lockout. That holds while no deployment is reachable from the internet.
- A disk failure loses everything since the last dump, and the dumps sit on the same disk.
- A build that rots between deployments goes unnoticed until the next `pnpm deploy:build`.
- Decision 0023 keeps its text; it gets a note that links this record when this record is implemented. The documents that defer login throttling or metrics to a deployment are edited by the change that carries this record.

## Defaults for the owner's ruling

The owner rules on this default when accepting the record. Where the ruling differs, this record states the ruling before its pull request merges.

- **Metrics stay not built**, although a deployment target now exists. Revive when a deployment has a problem its logs cannot explain. This default was not part of the owner's grill of 2026-12-11.
