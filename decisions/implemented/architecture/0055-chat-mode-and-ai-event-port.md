---
id: 0055
title: Chat mode edits the whole map and the provider port yields events
kind: architecture
status: implemented
date: 2026-12-09
---

# Chat mode edits the whole map and the provider port yields events

## Problem

PRD story 4 asks for a side-panel conversation in which the AI changes the map. The chat model has to answer in words as well as edit, but [decision 0002](0002-multi-provider-ai-layer.md) defines the port as `streamOps → AsyncIterable<TreeOp>` and [decision 0003](0003-treeop-single-mutation-protocol.md) says providers emit TreeOps and nothing else. [Decision 0047](0047-grow-task-protocol-and-whole-map-context.md) left the chat model's map context open (TECH §10), and nothing defines where chat history lives.

## Decision

- **The port yields events.** `Provider.streamEvents(task, signal): AsyncIterable<AiEvent>` replaces `streamOps`. An event is `op` (a TreeOp), `text` (a reply delta), `usage` (a model turn's input tokens, cached input included, when the provider reports it) or `activity` (any chunk received). A task carries a list of tools, optional prior messages, `text: 'none' | 'stream' | 'collect'` and `limit: 'total' | 'idle'`. `AiMode` gains `import`, `chat` and `summary`. Generate and Grow keep their behaviour.
- **The map still changes only through TreeOps.** Reply text is shown and stored; it never mutates the map. Every op is validated and never repaired.
- **Retry only while nothing was emitted.** An `op` or `text` event reaching the caller counts; `usage` and `activity` do not. A `collect` task's text is held until its attempt ends normally, so a failed attempt has emitted nothing. A refusal or a timeout is never retried. The log event stays `ai.generate` with the wider `mode` and never carries content.
- **The chat model sees the whole map.** The outline gives every node a fresh `[nN]` alias in pre-order, shows notes in full and colour tokens, and marks the selected nodes. Collapse state and positions are excluded. One renderer serves Grow, Import and Chat.
- **Four tools:** `add_children`, `update_node` (text, note, colour), `delete_node` and `move_node` (reparent or reorder). A shadow forest rejects any call the reducer would reject, plus deleting or moving the primary root, a note change on a hidden note and an unknown colour. The model cannot touch collapse state, floating-root positions or create floating roots.
- **Edits apply directly.** Each user message is one AI session and one undo step under the shared lock. A reply with no edit leaves no undo step. A collapsed node that receives nodes is expanded inside that step. Closing the panel does not stop a running chat.
- **Replies render as Markdown** with no raw HTML and no images; a link shows as its text and URL and cannot be followed.
- **History is stored per map on the server, in full.** `chat_turns` holds turns and summaries in one append-only table under forced RLS, deleted with its map. The server stores a turn when the stream ends if it produced any text or op. The model sees the latest summary and every turn after it; compaction follows [decision 0056](0056-context-length-compaction-and-idle-limit.md). Raw tool calls are never replayed, because aliases change on every request.

## Alternatives considered

- **A second port method for text:** rejected; two streams from one model turn cannot be ordered against each other.
- **One chat tool taking a list of mixed ops:** rejected; a discriminated union inside one tool input is the shape weak tool-calling models get wrong most often, and nothing streams until the list closes.
- **Keeping the name `streamOps`:** rejected; the name would lie.
- **A second outline renderer for Chat:** rejected; it would duplicate the traversal, the encoding and the depth-number format.
- **The client stores turns after applying them:** rejected; a closed tab loses the turn, and the usage numbers live on the server.
- **History in the map document:** rejected; every autosave would carry the whole conversation.
- **Preview-then-apply, or a per-turn undo button:** not built. Revive when the owner reports that direct application is too risky.
- **A cap on ops per chat turn:** not built; `maxTurns` and the per-turn output bound are the limits. Revive when a real turn runs away.
- **History pagination and retention, and locking for concurrent chat from two tabs:** not built. Revive before the first deployment or on a slow load, and on the first reported conflict.

## Consequences

- This record amends decision 0002's port shape and decision 0003's "providers emit TreeOps and nothing else". 0002 stays the transport boundary and 0003 the only mutation protocol.
- It amends decision 0047 in two places: the task port (`streamEvents` with a list of tools replaces `streamOps` with one tool) and, for Chat only, the map context; Grow keeps its target-form outline without notes. It resolves TECH §10.
- Chat can delete or move anything except the primary root. Every turn is one undo step with exact inverses, and Stop keeps the History group.
- Reply text is model output shown to the user and stored. It reaches the next request only as a prior assistant message.
- A turn's stored change counts are what the server sent; a client-side reducer rejection rolls the turn back and stores it as `stopped` with counts that overstate it.
- Storing a `stopped` turn depends on the runtime finishing work after a disconnect; if it does not, one history entry is missing and the map is unaffected.
- How well real models follow the four tools and the "never mention aliases" rule is unknown; the live run proves one chat turn on one model.
- Implemented in [M5 Epic #530](https://github.com/DankerMu/mindsprout/issues/530): the event port and task fields in PRs [#594](https://github.com/DankerMu/mindsprout/pull/594), [#596](https://github.com/DankerMu/mindsprout/pull/596), [#600](https://github.com/DankerMu/mindsprout/pull/600), [#602](https://github.com/DankerMu/mindsprout/pull/602), [#597](https://github.com/DankerMu/mindsprout/pull/597) and [#603](https://github.com/DankerMu/mindsprout/pull/603); the outline, tools, schema, counts, history rendering and instruction in [#612](https://github.com/DankerMu/mindsprout/pull/612), [#604](https://github.com/DankerMu/mindsprout/pull/604), [#616](https://github.com/DankerMu/mindsprout/pull/616), [#613](https://github.com/DankerMu/mindsprout/pull/613), [#614](https://github.com/DankerMu/mindsprout/pull/614), [#615](https://github.com/DankerMu/mindsprout/pull/615) and [#625](https://github.com/DankerMu/mindsprout/pull/625); history storage and routes in [#627](https://github.com/DankerMu/mindsprout/pull/627), [#628](https://github.com/DankerMu/mindsprout/pull/628), [#629](https://github.com/DankerMu/mindsprout/pull/629), [#630](https://github.com/DankerMu/mindsprout/pull/630), [#638](https://github.com/DankerMu/mindsprout/pull/638), [#639](https://github.com/DankerMu/mindsprout/pull/639) and [#640](https://github.com/DankerMu/mindsprout/pull/640); the client, panel and mock e2e walk in [#642](https://github.com/DankerMu/mindsprout/pull/642)–[#650](https://github.com/DankerMu/mindsprout/pull/650); follow-ups [#654](https://github.com/DankerMu/mindsprout/pull/654), [#655](https://github.com/DankerMu/mindsprout/pull/655), [#656](https://github.com/DankerMu/mindsprout/pull/656) and [#657](https://github.com/DankerMu/mindsprout/pull/657). On 2026-12-11 one live chat turn over the Anthropic protocol passed in 3100 ms, adding one node with a reply ([live evidence](https://github.com/DankerMu/mindsprout/issues/530#issuecomment-7622579855)).
- [Decision 0069](0069-chat-history-paging-and-ai-signals.md) closes the deferred history item. The panel reads history in pages. The record sets separate conditions for revisiting a retention cap and locking concurrent chat from two tabs.
