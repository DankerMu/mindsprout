---
id: 0050
title: Collapse controls use child-specific labels
kind: feature
status: implemented
date: 2026-12-08
---

# Collapse controls use child-specific labels

## Problem

A collapsed node's context menu exposed two menuitems named 展开. The top-level action reveals existing descendants without AI, while `AI 生长 → 展开` starts a Grow session and spends the daily request budget. Identical visible and accessible names made the operations ambiguous to users, screen readers, and role-based automation.

## Decision

- **The collapse toggle is named 折叠子节点 / 展开子节点.** Its single registry label remains both the visible and accessible name and continues to dispatch only the target's existing `update_node` collapse operation.
- **Grow vocabulary is unchanged.** `AI 生长 → 展开` keeps its label, order, shortcut, request semantics, undo grouping, and established live-acceptance locator. On a collapsed target it remains distinct from 展开子节点.
- **The browser contract covers both actions.** A collapsed-target regression proves unique accessible names, zero Grow requests from the toggle, and exactly one settled expand session from Grow. No paid live run is added for this label-only change.

## Alternatives considered

- **Keep both visible labels and add an ARIA-only `AI 展开` alias:** rejected because it leaves the visual ambiguity and makes visible and accessible vocabulary diverge.
- **Rename Grow 展开 instead:** rejected because the four Grow action names are established M4 product vocabulary and changing them would unnecessarily migrate protocol documentation and live acceptance.
- **Keep the duplicate names and rely on menu hierarchy:** rejected because role-based name lookup remains ambiguous and users can still select the billable action by mistake.

## Consequences

- Active canvas and Grow specifications, the glossary, and affected tests use 折叠子节点 / 展开子节点 for collapse. Exact-name automation for the old toggle must migrate; Grow 展开 selectors do not change.
- [Decision 0003](../architecture/0003-treeop-single-mutation-protocol.md) retains target-only collapse and the single TreeOp mutation boundary. [Decision 0047](../architecture/0047-grow-task-protocol-and-whole-map-context.md) retains every Grow action and request contract; neither record is superseded.
- The owner selected this vocabulary on 2026-12-08 in issue #505. The change ships with a patch changeset and no runtime migration.
