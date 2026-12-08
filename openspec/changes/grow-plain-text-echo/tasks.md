# Tasks

## Risk Packs

- Selected — Public API / CLI / script entry: shared Grow prompts and assembler are provider-facing contracts; tasks 1.1–3.2 cover them and real adapters.
- Not selected — Config / project setup: no environment, build, package, or project configuration changes.
- Not selected — File IO / path safety / overwrite: no file or path behavior changes; downstream map persistence remains unchanged.
- Selected — Schema / columns / units / field names: tool `text` semantics and TreeOp payloads are pinned by tasks 1.1–2.2.
- Not selected — Auth / permissions / secrets: no identity, permission, key, or secret behavior changes.
- Selected — Concurrency / shared state / ordering: task 1.1 preserves accepted/complete state and task 3.1 preserves op ordering and shared adapter contracts.
- Not selected — Resource limits / large input / discovery: counts, token limits, and 40-character guidance do not change.
- Selected — Legacy compatibility / examples: shortened-text control, existing adapter contracts, and non-condense passthrough remain covered by tasks 1.1 and 3.1–3.2.
- Selected — Error handling / rollback / partial outputs: no decode/repair path is allowed; existing invalid-output behavior runs in owning and related tests under 3.1–3.2.
- Selected — Release / packaging / dependency compatibility: task 3.4 adds the required patch release note; no dependency, package, release-workflow, or lockfile changes.
- Selected — Documentation / migration notes: tasks 3.3–3.4 validate both modified requirements, the intentional exact-echo limitation, and the user-facing release note.

## 1. Condense Encoded-Echo Slice

- [x] 1.1 Add hard-coded raw/encoded pairs for `<`, `>`, `[`, `]`, backslash, CR, and LF to `grow-assembler.test.ts`; each exact echo must produce zero ops with accepted/complete, and an `A > B` to `A` control must still emit `update_node`. Run `pnpm vitest run src/contexts/ai/application/grow-assembler.test.ts` before production edits; record red encoded-echo cases and the green control.
- [x] 1.2 Export and reuse `outline.ts`'s existing `encodeOutlineText` in `grow-assembler.ts`; compare missing/raw/exact-encoded forms with lazy short-circuiting and no decoding. Rerun the owning assembler test and verify all cases green without changing non-condense assembly.

## 2. Plain-Text Prompt Slice

- [x] 2.1 Add assertions that all four `GROW_SYSTEM_PROMPTS` require unencoded plain-text tool `text` arguments and restoration of original characters when copying outline text. Run `pnpm vitest run src/contexts/ai/application/grow-prompt.test.ts` before the prompt edit and record the expected red result.
- [x] 2.2 Add one shared protocol line in `growInstruction`, without banning intentional literal backslashes or changing tool schemas; rerun the owning prompt test and verify all four actions green.

## 3. Sibling Contracts and Specification

- [x] 3.1 Run `pnpm vitest run src/contexts/ai/application/grow-assembler.test.ts src/contexts/ai/application/grow-prompt.test.ts src/contexts/ai/application/outline.test.ts src/contexts/ai/infrastructure/providers/anthropic.test.ts src/contexts/ai/infrastructure/providers/openai-compatible.test.ts`; verify owning behavior, op ordering, and byte-identical Claude/OpenAI-compatible Grow contracts.
- [x] 3.2 Run `pnpm vitest related --run src/contexts/ai/application/outline.ts src/contexts/ai/application/grow-assembler.ts src/contexts/ai/application/grow-prompt.ts` and `pnpm boundaries`; verify unchanged consumers, invalid-output handling, and module boundaries without paid calls.
- [x] 3.3 Complete full modified requirement blocks in the `ai-provider` delta, including exact-echo, shortened-text, plain-text prompt, no-repair, and adapter-parity contracts; run `openspec validate grow-plain-text-echo --strict --no-interactive`.
- [x] 3.4 Add a patch changeset describing the user-visible Grow fix in user terms and run `pnpm fmt:check`; verify the release note is formatted without expanding scope.
