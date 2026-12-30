---
id: 0076
title: Read material whole when possible and synthesise complete segments otherwise
kind: architecture
status: proposed
date: 2026-12-30
---

# Read material whole when possible and synthesise complete segments otherwise

## Problem

A large document may exceed one context window. Trimming its end can lose a correction to an earlier proposal. Rendering partial results before all segments succeed makes that failure look like a completed map.

## Decision

M7 D4 applies to the [confirmed editor path](0075-confirm-material-destination.md). Budget ordered text and inline images using [0056](../../implemented/architecture/0056-context-length-compaction-and-idle-limit.md)'s four-fifths allowance and ratio one. Prefer a whole Import. Otherwise read up to 16 contiguous segments in order on the same model, preserving every text fragment and each indivisible image. Require validated notes and ordered observations for every visual. Recheck the complete notes and target context before one synthesis. Refuse overflow without dropping evidence. Keep notes private and out of Chat.

Keep the 120-second idle limit per task. A permitted retry before output belongs to that task alone. Staged ops count as output for retries. A decoded tree call before required evidence or missing evidence at normal completion ends the job without retry. Stop or failure cancels remaining work.

Ordinary whole pastes retain [0054](../../implemented/architecture/0054-text-import-ai-mode.md)'s live streaming. For files and segmented sources, stage validated ops until successful terminal delivery and check the projected save size before publishing one [TreeOp group](../../implemented/architecture/0003-treeop-single-mutation-protocol.md). Discard failed batches. Preserve ordinary output-cap notices separately from incomplete input errors.

## Alternatives considered

Refusing every oversized source excludes long documents. Recursive summaries obscure omissions and multiply calls. Publishing each segment independently can leave contradictory branches.

## Consequences

- **Compatibility.** Direct JSON Import still refuses context overflow before inference with `context-too-large`. Chat compaction, Import scopes and output caps stay intact.
- **Exit.** Prove exact-fit admission, ordered reconstruction, visual coverage, synthesis overflow and cancellation with injected transports. Require the late correction in the owner's mixed-source trial.
- **Rollback.** Hold the dependent editor flow on failure. Discard incomplete results and cancel pending calls before reverting segmentation. Never retry a completed prefix or substitute a shorter source.
