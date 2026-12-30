---
id: 0078
title: Save layout as map metadata outside content history
kind: architecture
status: proposed
date: 2026-12-30
---

# Save layout as map metadata outside content history

## Problem

Users expect a map to open in the same direction on another device. A direction change should leave the order of ideas, the undo stack and the available content versions intact.

## Decision

M7 D6 adds optional `map.layout` to schema 1. Absence means `LR` and requires no write. Accept exactly `LR`, `TB` or `BOTH`. Save an effective change through normal metadata autosave with a fresh timestamp. Keep undo and redo intact. Under [0067](../../implemented/architecture/0067-version-history-on-save-and-restore-in-place.md), only root changes qualify for a save snapshot. Restore keeps the live direction, including absence, and stamps server time.

Use one measured projection for canvas and expanded [SVG and PNG](../../implemented/architecture/0066-export-in-the-browser-with-a-hand-written-svg.md). Grow rightward in LR and downward in TB. In BOTH, alternate each root's children right then left in tree order, retaining each branch's side down the subtree. Keep floating anchors fixed. Fit once after an explicit switch. For [0003 group dragging](../../implemented/architecture/0003-treeop-single-mutation-protocol.md), sort by x then y in TB and y then x otherwise, breaking ties by forest pre-order. Preserve Markdown and OPML tree order.

## Alternatives considered

A device preference cannot follow one map across browsers. A TreeOp would consume undo for display changes. Persisting positions duplicates the projection and ties old documents to one set of font measurements.

## Consequences

- **Compatibility.** Ship strict readers before writers. No SQL migration or version backfill is required. Layout stays outside the AI outline. Existing last-successful-save behaviour still applies across devices.
- **Exit.** Verify old and invalid envelopes, owner isolation, cross-device reopen, roots-only restore, geometry and exports. Require the production drag target in all three directions.
- **Rollback.** Remove the selector before withdrawing writes. Keep readers and writers that accept and preserve stored directions. Block any downgrade that rejects or drops the field.
