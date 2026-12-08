# Proposal

## Why

Condense compares returned text with raw child text, so a model that copies the outline's encoded representation can turn an unchanged child into an `update_node` containing literal escape sequences. The Grow instructions also do not state that tool text uses the reverse, unencoded-plain-text direction.

## What Changes

- Treat a condense returned text equal to the current child's exact outline-encoded form as unchanged, without decoding or rewriting it.
- State in the shared protocol line for all four Grow actions that tool `text` arguments are unencoded plain text and outline escapes must be restored to original characters when copying.
- Reuse the single outline encoder; preserve every genuinely different returned text as an unmodified `update_node` payload.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ai-provider`: define plain-text tool arguments and the exact encoded-echo exception to condense updates.

## Impact

`outline.ts`, `grow-assembler.ts`, `grow-prompt.ts`, their owning tests, existing real-adapter contract tests, and `ai-provider`. No provider transport, map reducer, persistence, route, dependency, or paid-live behavior changes.

## Fixture Triage

Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (agree with expanded triggers: shared provider prompts, TreeOp assembly, and persisted user-map effects)
Blast radius: unchanged user text can be replaced by literal escapes and persisted, or a legitimate literal-text update can be suppressed
Selected risk packs: Public API / CLI / script entry; Schema / columns / units / field names; Concurrency / shared state / ordering; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: hard-coded encoded-echo and prompt cases red before and green after each implementation slice; shortened-text control; owning and real-adapter tests; related tests; boundaries; strict OpenSpec validation
