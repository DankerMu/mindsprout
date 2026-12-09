# Proposal

## Why

On a collapsed node, the context menu exposes two accessible names `展开`: one reveals existing descendants, while `AI 生长 → 展开` starts a billable AI session. Owner approved renaming only the collapse toggle to `展开子节点` / `折叠子节点`, preserving the established Grow vocabulary.

- Issue type: accessibility bugfix
- Fixture level: expanded
- Upstream suggested level: absent (expanded: shared menu entrypoint and three sibling capability contracts)
- Blast radius: stale labels reintroduce ambiguous menu activation; an over-broad rename could break Grow and paid live acceptance
- Selected risk packs: integration, invariant-state, test-evidence, spec-compliance
- Evidence floor: focused unit and collapsed-target browser tests fail before the production label change and pass after; complete context-menu and node-grow E2E specs plus docs/decisions/format gates pass

## What Changes

- Rename the collapse toggle's visible and accessible label to `折叠子节点` or `展开子节点` from current node state.
- Keep Grow's four labels, order, shortcut, requests, and behavior unchanged; update only affected existing assertions and add one collapsed-target browser regression.
- Synchronize canvas specifications, glossary, a patch changeset, and decision 0050. Do not edit archived changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `canvas-editing`: rename the collapse toggle in the context-menu and item-scope contracts.
- `canvas-layout`: point collapsed-subtree behavior at the renamed toggle.
- `node-grow`: require Grow `展开` to remain distinct from the collapse toggle on collapsed targets.

## Impact

Changes the menu registry label, focused unit/E2E assertions, one collapsed-target browser test, terminology docs, and release metadata. No API, TreeOp, menu id/order/count, persistence, or Grow behavior changes.
