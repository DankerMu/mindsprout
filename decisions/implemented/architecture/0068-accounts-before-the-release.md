---
id: 0068
title: Accounts before the release
kind: architecture
status: implemented
date: 2026-12-21
---

# Accounts before the release

## Problem

[Decision 0023](../../implemented/architecture/0023-self-hosted-accounts-on-postgres-rls.md) deferred OAuth and email login to the M6 launch, changing your own password to the first public deployment, and concurrent-edit protection to user reports. It left two items to be reassessed at the first public deployment: the rule that the first registrant becomes admin, and the forgotten administrator password. A user cannot change their own password, and on a fresh database whoever registers first becomes the admin. PRD §5 says third-party and email login are to be evaluated before the release. M6 deploys ([decision 0058](../../proposed/architecture/0058-deployment-by-offline-bundle.md)). The rules are `openspec/changes/archive/2026-12-27-m6-export-and-history` design D10 and D12.

## Decision

- **A user changes their own password.** `POST /api/auth/password` takes the current and the new password. On success one transaction replaces the hash, only if it is still the one the current password was verified against, and deletes every other session of the account; the requesting session stays. A wrong current password answers 403 `invalid-credentials`, because the client reads 401 as an expired session. The settings page has a 修改密码 section.
- **New passwords are at least 6 characters.** A password set by registration or by a password change is 6–256 UTF-16 code units. Registration asks for it twice. Sign-in keeps accepting 1–256, so a shorter existing password still signs in. An administrator's reset generates the password and is unaffected.
- **The administrator is named by `ADMIN_USERNAME`.** An account becomes admin on registration only when its username equals the optional key `ADMIN_USERNAME` exactly and no admin exists. With the key unset, nobody becomes admin on registration. An admin already in the database stays admin. The single-admin guarantee in the database stays.
- **Not built**, each with the condition that revives it:

  | Not built                                                      | Revive when                                                          |
  | -------------------------------------------------------------- | -------------------------------------------------------------------- |
  | OAuth and email login                                          | users ask for third-party login, or manual recovery becomes a burden |
  | A registration switch or invite codes; registration stays open | abuse                                                                |
  | Concurrent-edit protection                                     | the first report of overwritten edits                                |

- Locking for concurrent chat from two tabs falls under concurrent-edit protection; its revive condition is in [decision 0069](0069-chat-history-paging-and-ai-signals.md).
- **A forgotten administrator password stays a limitation.** An administrator who forgets the password has no recovery inside the product, and the README keeps that limitation. Revive when an administrator is locked out.
- **Amends decision 0023:**
  - its first-registrant admin rule is replaced by `ADMIN_USERNAME`;
  - its deferral of OAuth and email login "before the M6 public launch" is closed: they are not in v1;
  - its deferral of changing your own password is closed: it is built;
  - its trigger for concurrent-edit protection stays, recorded above;
  - its two reassessments are done: the first-registrant rule is replaced as above, and the forgotten administrator password stays a limitation.
- Login throttling is [decision 0061](../../proposed/process/0061-login-throttling-ci-deployment-backups-and-metrics-not-built.md)'s. Decision 0023's other deferrals, timed save retry and Drizzle, are unchanged.

## Alternatives considered

- **Keep decision 0023's first-registrant rule:** rejected; on a fresh deployment the admin is whoever registers first, whoever that is.
- **OAuth and email login before the release, as decision 0023 deferred them:** not built; the revive condition is above.
- **A registration switch or invite codes:** not built; the revive condition is above.
- **Concurrent-edit protection, an edit lock or revision check:** not built; decision 0023 chose last-write-wins with a documented limitation, and the revive condition is above.

## Consequences

- **Breaking for a fresh database:** the first registrant is no longer admin unless it uses the configured name. A local or test database that relied on the old rule has no admin until the key is set. The Playwright verification server sets `ADMIN_USERNAME` to its setup's admin; `.env.example` documents the key; `docs/engineering/database.md` gives the one SQL statement that promotes an account registered before the key was set.
- A session holder can test current-password guesses without a limit, the same exposure as sign-in.
- A temporary password set by an administrator stays valid until its user changes it.
- Decision 0023 keeps its text; it gets a note that links this record when this record is implemented. PRD §5's 账号 line cites this record from the change that carries it; the other documents that state the first-registrant rule or the 1–256 registration rule are edited by the tasks that make them false.

## Defaults for the owner's ruling

The owner rules on this default when accepting the record. Where the ruling differs, this record states the ruling before its pull request merges.

- **A forgotten administrator password stays a limitation; revive when an administrator is locked out** (the bullet above). This outcome was not part of the owner's grill of 2026-12-11.
