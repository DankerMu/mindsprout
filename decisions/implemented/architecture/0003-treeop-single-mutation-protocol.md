---
id: 0003
title: TreeOp is the only way to mutate a MindMap
kind: architecture
status: implemented
date: 2026-11-05
---

# TreeOp is the only way to mutate a MindMap

Status: active — op list extended by 0004 (forest; `add_root`, `set_root_position`, `move_node` detach); domain purity refined by 0005 (zod is the one permitted package)

## Problem

Three AI interaction modes (one-shot generation, node-level Grow, conversational editing) plus manual editing all change the same tree. If each path mutates state directly, undo/redo, streaming rendering and provider portability each need bespoke handling.

## Decision

- A `MindMap` is a JSON forest with one primary root (0004); the canvas is a projection of it.
- Every tree-state mutation — human or AI — is a `TreeOp` (`add_children`, `add_root`, `update_node`, `delete_node`, `move_node`, `set_root_position`, `replace_children`; see 0004) applied by one reducer in the `map` context's domain layer.
- An AI session groups its ops into one undo unit; streaming renders ops as they arrive.
- Providers emit `TreeOp`s and nothing else (decision 0002).

## Alternatives considered

- **AI rewrites the whole tree, diffed on the client** — lost: diffing trees for undo is lossy and streaming becomes all-or-nothing.
- **Separate reducers per interaction mode** — lost: three implementations of the same invariants is the canonicality violation `AGENTS.md ## Code Canonicality` forbids.
- **Markdown as the exchange format** — lost: parsing is ambiguous for node identity and moves; JSON ops carry ids.

## Consequences

- **M7 proposals.** [0076](../../proposed/architecture/0076-bounded-material-synthesis.md) and [0077](../../proposed/architecture/0077-preview-primary-tree-replacement.md) would stage batches and previews before publication. [0078](../../proposed/architecture/0078-map-layout-preference.md) would adapt group drag order to direction. The single reducer remains authoritative.
- `src/contexts/map/domain/` owns `TreeOp` + reducer and is pure (no framework imports — enforced by `pnpm boundaries`).
- The Zustand editor store lives in `src/contexts/map/application/editor-store`; tree changes dispatch ops, while selection stays in its session-only UI slice. `src/app` supplies the session `MapRepository`; `src/components/editor/EditorSession` owns store creation, repository injection, and pagehide/unmount listeners. Direct state mutation is a review rejection (`AGENTS.md ## Important Development Notes`).
- Library rename and `EditorState.rename` share one application metadata transform: only `title` and `updatedAt` change, independently of root text and without a TreeOp or history entry. Library rename validates the captured repository ID before writing. Confirmed library deletion removes the captured key without reading tree content, including listed newer or odd-version records; unsummarizable records remain outside the library. Pending library mutations share the create lock and belong to their initiating repository lifetime.
- `EditorView` supplies controlled selection state and actions to the canvas. Click, rubber-band and navigation use those actions without changing map identity, history or persistence. React Flow's native selection, positional keyboard edits and deletion are disabled so gestures have one selection authority.
- Inline titles keep drafts local and finish through the session's `commitTitle` / `cancelEdit` actions. Terminal events are idempotent; the UI checks live edit identity and visibility before committing and cancels hidden rename targets. Canvas selection and pan shortcuts stay inert during text entry.
- Tab/Enter creation calls the store's `createNode` action; expansion and naming share its group, and cancellation restores the group and prior selection. The existing title input waits for a new React Flow node's measurement if its initial hidden wrapper rejects focus. Open creation groups remain excluded from autosave; the canvas does not dispatch independent add/expand operations.
- Node-drag positions are temporary controlled canvas state, not map mutations. A gesture freezes the selected top-most subtrees and their visual y/x order (tree-order ties); every visible descendant follows the grabbed node's delta exactly once, including when the grab is a selected descendant. The application drop planner uses original layout boxes for pointer hit-testing and the grabbed top-left plus frozen member offsets for placement. An accepted stop rechecks live map, selection membership and editing, then dispatches the complete existing-TreeOp list inside one `runGrouped('move')`; selection pruning during dispatch cannot change that list. A set containing the primary root, or a drop targeting a member or its descendant, refuses the whole set. Refusal, cancellation and stale map/layout/selection discard every preview without history or persistence writes. React Flow owns neither final geometry nor tree state.
- A drag stop must match its source node and owning mouse or touch contact. Native input collisions cancel the preview and remain ineligible until held inputs end; library aborts must not leave temporary geometry behind or create a TreeOp.
- Node-drag autopan is enabled only for a live gesture. Cancellation keeps it disabled through one animation-frame boundary so queued library callbacks cannot attach to a replacement gesture. Replacement preview and drop remain immediate; edge autopan resumes on native movement after that boundary.
- Context-menu entries are ordered application registrations over an explicit target, selection, layout positions and existing editor actions; rendering has no operation-specific branches. Creation, naming and deletion retain the store's grouping rules. Collapse and detach affect only the target, and detach uses its laid-out flow position rather than pointer or preview coordinates. Menu activation rechecks live map/layout and target ownership; dismissal or stale ownership cannot dispatch or steal a replacement edit's focus.
- One-level submenu child actions share the registry's live ownership checks; child Escape/ArrowLeft returns keyboard focus to the parent trigger. Color changes use `runGrouped('color')` over every selected ID, including selected ancestors and descendants, when the target is selected; an unselected target changes alone without replacing selection. Each change is an `update_node`, with `color: null` clearing the token.
- Notes keep local plaintext drafts for the sole selected node. Draft ownership includes the map ID and canonical node instance; canonical node changes refresh the draft. Dirty blur dispatches one `update_node` with the raw string or `null` only while that owner remains the sole selection. Unchanged/repeated blur and stale selection, removed/replaced nodes or changed maps cannot add a write. The menu selects its target and requests focus through a DOM-free callback; `EditorView` consumes each map-bound request once after render, without a second selection owner or ordinary-selection autofocus.
- [Decision 0055](0055-chat-mode-and-ai-event-port.md) amends "Providers emit `TreeOp`s and nothing else": a provider also yields reply text, usage and activity events. TreeOps stay the only way a model changes the map.
