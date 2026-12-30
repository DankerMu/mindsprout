---
id: 0077
title: Preview a detached primary tree before replacing edited branches
kind: architecture
status: proposed
date: 2026-12-30
---

# Preview a detached primary tree before replacing edited branches

## Problem

Regenerating directly into an edited map could erase manual changes or autosave a partial tree. Even a complete answer can arrive after the user changes maps.

## Decision

M7 D5 runs Generate from the editable primary text or map-scope [Import](../../implemented/architecture/0054-text-import-ai-mode.md) on a detached childless root. Retain only the latest consented paste or file in editor memory for this visit. Require fresh planning and consent on reuse. Clear material on departure or loss of the owning session.

Stage the candidate with the [0003 reducer](../../implemented/architecture/0003-treeop-single-mutation-protocol.md). Require a complete, nonempty, untruncated result. Recheck the attempt, visit, account, map, root and content revision at completion and confirmation. Keep drafts outside exports, history, versions and autosave.

Warn about lost branch edits before explicit 替换. Check retained IDs and projected write size. Apply root text, expansion and `replace_children` atomically in one undo group. Preserve primary identity, note and colour, floating trees, title (even 新导图), layout and Chat. Only the confirmed edit enters ordinary autosave.

## Alternatives considered

Applying live ops and undoing on cancellation can expose drafts to saves. Restoring a saved version discards local history and cannot give this edit one-step undo.

## Consequences

- **Compatibility.** Ordinary initial creation keeps its naming and partial-result semantics. Regeneration preserves the title even when the material supplied a new root name.
- **Exit.** Verify stale, stopped, failed and rejected previews leave the live document and both history stacks intact. Check exact undo, redo without another call and reload after a successful save.
- **Rollback.** Withdraw the command and discard outstanding candidates. Confirmed edits remain ordinary trees with their normal undo and recovery paths.
