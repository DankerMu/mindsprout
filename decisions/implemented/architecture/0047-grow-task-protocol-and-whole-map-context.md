---
id: 0047
title: Grow tasks use whole-map context and prompt-target counts
kind: architecture
status: implemented
date: 2026-12-06
---

# Grow tasks use whole-map context and prompt-target counts

## Problem

The provider pipeline is shaped around one-shot Generate: a topic in, a fixed tool and assembler through up to four model turns. Node-level Grow needs four different actions without duplicating every provider adapter or weakening the TreeOp boundary. PRD §4 and TECH §5.4 also limit context to a path, siblings and children, which prevents the model from avoiding duplicates elsewhere in the map. Finally, treating the requested child counts as hard lower bounds would reject short but usable answers and spend another model call on a retry.

## Decision

- **One task-based provider port serves Generate and Grow.** `Provider.streamOps(task: AiTask, signal)` receives the mode, optional Grow action, constant system instruction, user turn, one tool, a fresh assembler factory, turn bound and effort. It also carries the subject and ordered child aliases needed by the deterministic mock. Generate retains its existing prompt, tool, caps, four-turn bound and medium effort; every Grow attempt has one model turn and low effort. The existing wrapper keeps its name, retry, 120-second limit, cancellation and `ai.generate` event, with a `mode` log field.
- **The shared loop accepts work rather than requiring an op.** An attempt with no accepted tool call is invalid output. An accepted `condense` call may legitimately emit no ops. All output is validated and never repaired, and every created id comes from the server.
- **Grow receives the whole current map as an outline.** The client sends the map title and its in-memory forest; the server strictly validates unique ids, the target and the action before provider resolution. The iterative renderer emits every node's text in depth-first order with a numeric depth, marks the target and aliases its direct children as `c1` … `cN`. Notes, colours, positions and collapsed flags are excluded. There is no per-item trimming or depth limit within the 1 MiB request bound. This revises PRD §4 for node-level Grow only and replaces the path/siblings rule in TECH §5.4; the chat mode's context remains an M5 question.
- **Each action has one tool and one assembler.**

  | Grow action | Tool               | TreeOps and scope                                                                                                                   |
  | ----------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
  | `expand`    | `add_children`     | Append fresh children to the target.                                                                                                |
  | `reframe`   | `replace_children` | Replace the target's child list with fresh subtrees.                                                                                |
  | `condense`  | `keep_children`    | Update retained child texts where changed, then delete omitted existing children; retained subtrees keep their ids and descendants. |
  | `examples`  | `add_children`     | Append fresh example children to the target.                                                                                        |

  No action changes anything above or beside the target. The Grow `add_children` tool has no `parentId`; the target is already fixed by the request.

- **The counts are prompt targets, not lower-bound validation.** `expand` and `reframe` ask for 3–7 children; `examples` asks for 2–4. The server truncates above 7 or 4 respectively and accepts any valid call with at least one child. `condense` accepts a non-empty set of unique, known aliases. Node text of at most 40 characters is likewise an instruction, not a server length cap.

## Alternatives considered

- **A separate `growOps` method or per-action adapters:** rejected because the transport is unchanged and copying the turn loop across three providers creates parallel implementations.
- **Passing the whole map to adapters:** rejected because adapters remain transports. Tasks carry only the outline and the small mock-specific facts they consume.
- **Path, siblings and children only:** rejected for Grow because the model cannot see duplicates on other branches. This decision does not settle the chat mode's context.
- **Reading the stored map on the server:** rejected because autosave may lag the editor and it would couple AI request assembly to account persistence.
- **Real node ids or an indented outline in the prompt:** rejected. Long generated ids are unreliable for models to copy, while indentation grows quadratically with depth; aliases and numeric depths avoid both problems.
- **Hard lower bounds on child counts:** rejected because a short usable answer would become invalid output and trigger a paid retry.
- **Condense through `replace_children` with reused ids:** rejected because every retained subtree would have to be re-sent, and a model omission could silently lose grandchildren.

## Consequences

- [Decision 0002](0002-multi-provider-ai-layer.md) remains the multi-provider transport boundary and [decision 0003](0003-treeop-single-mutation-protocol.md) remains the only mutation protocol. The task generalises the provider request without adding a second output channel.
- The AI context owns tasks, instructions, tools, assemblers and outline rendering; provider adapters consume tasks without learning map semantics. Generate behaviour stays unchanged apart from shared task plumbing.
- Whole-map prompts increase token exposure per call. The request byte bound and [decision 0048](../feature/0048-platform-ai-daily-request-quota.md) bound size and call volume; notes are never included.
- `reframe` and `condense` can remove subtrees, but their TreeOp inverses restore them in the session's single undo unit. A keep-all-unchanged `condense` completes with no op and no history entry.
- [Decision 0055](../../proposed/architecture/0055-chat-mode-and-ai-event-port.md), proposed, replaces `streamOps` and its single tool with `streamEvents` and a list of tools, and settles the chat mode's context as the whole map with notes; Grow's outline is unchanged. [Decision 0053](../../proposed/feature/0053-remove-platform-ai-daily-quota.md), proposed, removes the call-volume bound of decision 0048 cited above.
