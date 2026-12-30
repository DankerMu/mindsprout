---
id: 0067
title: Version history kept on save and restored in place
kind: architecture
status: implemented
date: 2026-12-21
---

# Version history kept on save and restored in place

## Problem

A bad edit or a bad AI turn that was saved cannot be taken back once the page is closed: the undo history is not persisted, and `PUT /api/maps/{id}` upserts one row and keeps nothing of the content it overwrites. PRD §5 promises 版本历史 and TECH §3 names `map_versions` for M6. [Decision 0003](../../implemented/architecture/0003-treeop-single-mutation-protocol.md) makes the TreeOp the only way tree state changes, and a restore changes a map's whole tree. The rules are `openspec/changes/archive/2026-12-27-m6-export-and-history` design D7 and D8.

## Decision

- **Storage.** One migration adds `map_versions (id, owner_id, map_id, roots, node_count, created_at)` with a foreign key to `maps` that cascades on delete, under row-level security enabled and forced with the owner policy `chat_turns` uses, as [decision 0023](../../implemented/architecture/0023-self-hosted-accounts-on-postgres-rls.md) requires. The application role gets `select`, `insert` and `delete`. A version is `roots` only: it holds no title, and a restore leaves the title as it is.
- **A version is taken on save.** Inside the save's transaction, after locking the stored row, the stored `roots` become a version when a row is stored, its `roots` differ from the incoming ones, and the map has no version or its newest is at least 10 minutes old by the database clock. A save over a stored row of another schema version stores none. A failure to store the version fails the save.
- **Retention.** At most 20 versions per map, the oldest deleted in the same transaction; versions go with their map.
- **Routes.** `GET /api/maps/{id}/versions` lists them newest first, by time and node count. `POST /api/maps/{id}/versions/{versionId}/restore` restores one in one transaction: it locks the map row, stores the current `roots` as a version whatever the 10-minute rule says, replaces the map's `roots` with the version's and applies the retention. It answers with the map as `GET /api/maps/{id}` does.
- **The 版本 dialog.** 版本 in the editor header, after 导出, opens 版本历史, which reads the list each time it opens. 恢复 asks for confirmation, flushes a pending save, then posts the restore. On success the editor replaces its document with the answer, clears the undo and redo history and the selection, and keeps the title and the chat history. The dialog cannot be closed while a restore is in flight. 版本 is disabled while any AI session runs.
- **A restore is a document replacement, not a tree mutation.** A restore replaces the whole document, on the server as a save does and in the editor as opening a map does, outside the reducer and the undo history. It applies no TreeOp, so decision 0003 is cited and not amended: its rule governs edits to an open document. A restore stamps the map's `updatedAt` on the server; it is the one write that does not go through the editor's save.
- **Not built**, with the condition that revives it:

  | Not built                                                                            | Revive when |
  | ------------------------------------------------------------------------------------ | ----------- |
  | A version preview, a manual "save version" control, version names, time-based expiry | a user asks |

- It supersedes and amends no decision record.

## Alternatives considered

- **Snapshot the incoming content on save:** rejected; the stored content is what a later save destroys, and the incoming content is still the live map.
- **Let the dialog close during a restore and drop a late answer:** rejected; the server has restored by then, so the editor would keep showing the old content and its next save would overwrite the restored map.
- **A version preview, a manual "save version" control, version names, time-based expiry:** not built; the revive condition is above.

## Consequences

- **M7 proposal.** [0078](../../proposed/architecture/0078-map-layout-preference.md) would keep the map’s display direction outside snapshots and preserve it on restore. The roots-only version policy remains in force.
- A restore is atomic against a concurrent save, but another tab open on the map overwrites the restored content with its next save. That is the concurrent-edit limitation of [decision 0068](0068-accounts-before-the-release.md); the overwritten content is a version only under the 10-minute rule.
- The first changed save after a map is created stores the empty map as a version. It costs one of the 20 slots and ages out.
- Every save gains a row lock, a `jsonb` comparison and at most one insert and one delete, inside the transaction it already has.
- A version can be as large as the map (1 MiB), 20 per map, with no quota.
- The migration is forward-only and additive; dropping the table loses only versions.
- `CONTEXT.md` Core Invariants and PRD §5 and §9 are edited by the tasks that make them false.

## Defaults for the owner's ruling

The owner rules on this default when accepting the record. Where the ruling differs, this record states the ruling before its pull request merges.

- **A restore is a document replacement, not a tree mutation, and stamps `updatedAt` on the server** (the bullet above). This wording was not part of the owner's grill of 2026-12-11.
