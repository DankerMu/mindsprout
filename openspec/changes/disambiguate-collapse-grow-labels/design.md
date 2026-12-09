# Design

## Context

The registry computes the collapse label from `collapsed` state and the renderer uses that label as the menu item's accessible name. Grow's `展开` is a separate child of `AI 生长`. The conflict is therefore solved at one production seam without adding ARIA-only divergence.

Sibling contracts are `canvas-editing` (menu and target scope), `canvas-layout` (collapsed rendering and indicator behavior), and `node-grow` (Grow labels and collapsed-target execution). Existing live acceptance locates Grow `展开`; it must remain untouched and is not run locally because it uses a paid owner key.

## Goals / Non-Goals

**Goals:**

- Make the two operations uniquely locatable by visible and accessible name on a collapsed target.
- Prove the collapse toggle sends zero Grow requests and AI Grow sends exactly one successful `expand` request with the established append behavior.
- Cut every active contract and assertion over to the approved vocabulary atomically.

**Non-Goals:**

- No Grow label, menu id/order/count, shortcut, request payload, undo grouping, or layout changes.
- No ARIA-only alias, new menu item, global text replacement, archived-change edit, paid live run, or release workflow change.

## Decisions

1. **Rename only the collapse toggle.** `折叠子节点` / `展开子节点` describes the existing-descendant operation and was explicitly selected by the owner. Renaming Grow would churn the M4 vocabulary and paid live locator without addressing the toggle's ambiguity as directly.
2. **Keep visible and accessible names identical.** The existing registry label already drives both; an ARIA-only alias would leave the visual ambiguity unresolved.
3. **Add one browser regression in `node-grow.spec.ts`.** It uses the real menu and existing `chooseGrow` / `expectSettledGrow` helpers. After visible/map state settles, it requires zero Grow requests for `展开子节点`, then one successful request and the expected appended children for Grow `展开` on a collapsed target. No sleep or premature negative assertion is allowed.
4. **Prove red before green.** First update both dynamic-label unit assertions and add the focused browser case, then run them against unchanged production and retain the failures. Change the single production label only afterward and rerun green.
5. **Update all active terminology surfaces, not history.** Modify complete requirement blocks in three capability deltas and add a glossary distinction. Decisions 0003 and 0047 retain their semantics and are cross-linked by new decision 0050 rather than superseded.

## Risks / Trade-offs

- [A broad rename breaks Grow selectors] → Change only the collapse registry expression and assertions that target the toggle; leave `AI 生长 → 展开` and `ai-live.spec.ts` untouched.
- [A negative request assertion races the click] → Await descendant visibility and settled map state before counting zero requests; use the existing settled Grow helper before counting one.
- [The branch carries the prior #478 archive commit] → Disclose commit `d54882a720` as an intentional OpenSpec merge follow-up in the PR and review it separately from #505 runtime scope.

## Migration Plan

This is a label-only patch. Users and tests that addressed the collapse toggle by its old exact name must use `折叠子节点` / `展开子节点`; Grow `展开` locators are unchanged. Revert the label, contracts, tests, glossary, changeset, and decision together to roll back.
