---
id: 0069
title: Chat history paging and AI signals
kind: architecture
status: implemented
date: 2026-12-21
---

# Chat history paging and AI signals

## Problem

`GET /api/maps/{id}/chat` returns every turn of a map in one answer. [Decision 0055](../../implemented/architecture/0055-chat-mode-and-ai-event-port.md) deferred one item with three parts: "History pagination and retention, and locking for concurrent chat from two tabs: not built. Revive before the first deployment or on a slow load, and on the first reported conflict." M6 deploys ([decision 0058](../../proposed/architecture/0058-deployment-by-offline-bundle.md)).

Separately, AI output that a cap cut short ends silently: Generate's caps, the Import caps of [decision 0054](../../implemented/architecture/0054-text-import-ai-mode.md) and Grow's child cap of [decision 0047](../../implemented/architecture/0047-grow-task-protocol-and-whole-map-context.md) drop nodes, and `done` is `{}`. The editor learns that no AI is configured only after a request fails with `ai-unavailable`. The rules are `openspec/changes/archive/2026-12-27-m6-export-and-history` design D9, D11 and D12.

## Decision

- **Chat history is read in pages.** A page is 50 turns with the summary markers that lie among them, in ascending order. `GET /api/maps/{id}/chat` answers `{ entries, hasMore }` with the newest page; `?before=<entry id>` answers the page just older than that entry, and a malformed cursor answers 400 `invalid-cursor`. Reading page after page returns each entry once.
- **The panel loads the newest page once per map visit.** While an older turn exists, 加载更早 above the oldest entry loads the next page and keeps the entry being read where it was on screen. It is disabled while a chat turn is pending or the history is being cleared.
- **Paging is the panel's view only.** What the model sees of the history ([decision 0056](../../implemented/architecture/0056-context-length-compaction-and-idle-limit.md)), clearing, and the storage of every turn in full stay as decision 0055 has them.
- **Truncation is reported.** The Generate, Import and Grow assemblers record that a cap dropped at least one node; the flag is the assembler's, not a provider event, and a retried request reports the attempt that completed. Stopping early, the model-turn limit and ignored Grow calls are not truncation. The `done` event of Generate, Grow and Import is `{ "truncated": <boolean> }`, always present; Chat's `done` is unchanged. A session that ends with `truncated` true raises the `info` notice `AI 输出超出上限，超出的部分未加入导图`. The caps themselves are unchanged. The mock provider gains one Generate script over a cap, selected by the reserved topic `mock:over-cap`.
- **The editor knows up front whether AI is configured.** `GET /api/ai/status` answers `{ available }`, false exactly when resolving the user's provider answers `ai-unavailable` ([decision 0044](../../implemented/architecture/0044-user-supplied-provider-settings.md)); it calls no provider. The editor asks once when it opens a map, without waiting to render, and a negative answer shows `AI 未配置` on every surface that reads it before any request. A failed status request changes nothing.
- **Decision 0055's deferred item is closed, part by part:**

  | Part                                      | Outcome                                                                                            | Revive when                                                           |
  | ----------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
  | History pagination                        | built                                                                                              |                                                                       |
  | A retention cap on chat history           | not built                                                                                          | a map's history is slow to load, or the table's size becomes a burden |
  | Locking for concurrent chat from two tabs | not built, under concurrent-edit protection ([decision 0068](0068-accounts-before-the-release.md)) | the first reported conflict                                           |

- **Amends decision 0055** for that deferred item only: its revive condition "before the first deployment" is replaced by the outcomes above. It supersedes no decision record. Decisions 0047 and 0054 keep their caps; this record adds the report.

## Alternatives considered

- **Keep returning the whole history in one answer, as decision 0055 left it:** rejected; decision 0055 deferred pagination to the first deployment, which M6 is.
- **A retention cap on chat history:** not built; the revive condition is above.
- **Locking for concurrent chat from two tabs:** not built; the revive condition is above.

## Consequences

- Clients of the Generate, Grow and Import routes see a new required field in `done`; the only client ships with the server.
- The `chat_turns` table grows without bound; only the panel's read is bounded.
- Two tabs can chat on one map at once; a conflict between them is the concurrent-edit limitation of decision 0068.
- Decision 0055 keeps its text; it gets a note that links this record when this record is implemented. The documents that state the unpaged answer or a `done` of `{}` are edited by the tasks that make them false.

## Defaults for the owner's ruling

The owner rules on these defaults when accepting the record. Where the ruling differs, this record states the ruling before its pull request merges.

- **A retention cap on chat history is not built; revive when a map's history is slow to load or the table's size becomes a burden.**
- **Locking for concurrent chat from two tabs is not built, under concurrent-edit protection; revive on the first reported conflict.**

Neither outcome was part of the owner's grill of 2026-12-11.
