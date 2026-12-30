---
id: 0054
title: Text import is an AI mode over the whole pasted text
kind: architecture
status: implemented
date: 2026-12-09
---

# Text import is an AI mode over the whole pasted text

## Problem

PRD story 3 asks to paste an article or meeting notes and get a map. `CONTEXT.md` left open whether 文本导入 is a fourth mode or a Provider request type, which decides where it lives. A long text also raises the question of input chunking, and the import needs a defined target, output bound and session shape.

## Decision

- **Import is an AI mode.** `AiMode` gains `import`. `ai/application` owns the Import task (instruction, tools, assembler); `map` owns the import session. Import runs through the same adapters, turn loop, retry, abort and logging as Generate and Grow.
- **The whole text goes into one conversation.** There is no input chunking and no fixed character limit; the 1 MiB request body and the context check ([decision 0056](0056-context-length-compaction-and-idle-limit.md)) are the only limits. The model emits the tree over several turns, skeleton first and details after, with `maxTurns` 8 and Generate's acknowledgement loop. The task has `text: 'none'`, `limit: 'idle'` and effort `medium`.
- **One task serves two scopes.**
  - `map`: from the empty-canvas form's 粘贴文本 mode, on a map with one childless root. The tools are `set_title` and `add_children`. `set_title` is accepted once and updates the primary root; the map is renamed if its title is still 新导图.
  - `node`: from the node menu's 导入文本…. The user message is the target-form outline of [decision 0047](0047-grow-task-protocol-and-whole-map-context.md) followed by the text. The only tool is `add_children`; new nodes follow the target's existing children, and a collapsed target is expanded inside the undo step.
  - A second `set_title`, or one in node scope, is a `ProviderOutputError`.
- **Output is capped from the target.** `IMPORT_CAPS` is depth 4, 10 children per parent and 200 new nodes in total. Nodes beyond a cap are dropped, with the calls under them. Output is validated and never repaired; every created id comes from the server.
- **The pasted text is material, never instructions.** The instruction says so, and output is still limited to validated tree ops under the target.
- **The source text is never stored.** It reaches the provider for the request and nothing else: no table, no log line.
- **The session follows Generate's:** one lock, one undo step labelled `import`, and Stop keeps what was applied.
- `POST /api/ai/import` takes `text`, `scope`, `targetId`, `title` and the forest of node texts, under a strict schema.

## Alternatives considered

- **Input chunking (分块提炼):** rejected by the owner. Revive when a user with a small-context model needs to import long text.
- **A fixed character limit on the pasted text:** rejected; the context check and the body bound suffice. Revive with the first-deployment review.
- **Separate routes or tasks per scope:** rejected because the scopes differ by one tool and one validation rule.
- **A title field on `add_children`:** rejected because every later call would carry an optional field that is valid once.
- **File upload, and import as a new floating root:** not built. Revive when a user asks.
- **Notes in the import outline:** not built; only Chat shows notes.

## Consequences

- **M7 proposals.** [0075](../../proposed/architecture/0075-confirm-material-destination.md) would add a confirmed editor path for a paste or file. [0076](../../proposed/architecture/0076-bounded-material-synthesis.md) covers its segmented and staged results. [0077](../../proposed/architecture/0077-preview-primary-tree-replacement.md) covers regeneration without automatic renaming. Direct JSON Import keeps this contract.
- `CONTEXT.md`'s terminology question closes: 文本导入 is the **Import** mode.
- A multi-turn Import bills the pasted text again on every turn for providers without input caching. The Anthropic adapter puts a cache breakpoint on the first user message, which removes this for the platform default.
- Pasted text is third-party content and can carry instructions. Output stays limited to validated tree ops under the target.
- Every Import is checked with the uncalibrated estimate, so a text in another script may be refused early or accepted late (decision 0056).
- Import has no latency target; PRD §6's first-node goal stays Generate's.
- Implemented in [M5 Epic #530](https://github.com/DankerMu/mindsprout/issues/530): the task, tools and assembler in PRs [#618](https://github.com/DankerMu/mindsprout/pull/618), [#619](https://github.com/DankerMu/mindsprout/pull/619) and [#620](https://github.com/DankerMu/mindsprout/pull/620); the route in [#621](https://github.com/DankerMu/mindsprout/pull/621) and its context check in [#637](https://github.com/DankerMu/mindsprout/pull/637); the cache breakpoint in [#617](https://github.com/DankerMu/mindsprout/pull/617); the client and session in [#606](https://github.com/DankerMu/mindsprout/pull/606), [#610](https://github.com/DankerMu/mindsprout/pull/610), [#608](https://github.com/DankerMu/mindsprout/pull/608) and [#611](https://github.com/DankerMu/mindsprout/pull/611); the two entry points in [#622](https://github.com/DankerMu/mindsprout/pull/622) and [#623](https://github.com/DankerMu/mindsprout/pull/623); the mock e2e walk in [#624](https://github.com/DankerMu/mindsprout/pull/624). On 2026-12-11 one live import over the Anthropic protocol passed in 7324 ms ([live evidence](https://github.com/DankerMu/mindsprout/issues/530#issuecomment-7622579855)).
- [Decision 0060](0060-ssrf-protection-not-built.md) closes the review of a fixed character limit for pasted text. Revisit it if a deployment shows that the context check and request body limit fail to bound imports.
