# Design

Change surface: `encodeOutlineText` in `outline.ts`, condense comparison in `grow-assembler.ts`, shared protocol in `grow-prompt.ts`, and the two existing `ai-provider` Grow requirements.
Must preserve: one encoder and its wire format; first-call judgement; op validity and ordering; fresh ids; all expand/examples/reframe passthrough behavior; genuinely changed condense text; invalid-output rejection without repair; fixed-prompt identity across real adapters.
Must add/change: export the existing encoder; short-circuit condense as missing text, equal raw text, then equal exact encoded raw text before emitting an update; add one shared plain-text protocol line.
Governing invariant: only text differing from both the raw current child and its exact outline-encoded form emits `update_node`; every emitted text remains byte-for-byte the model's argument.
Sibling surfaces: outline rendering and aliases; `assembleChildren` for non-condense actions; keep/delete ordering; Claude and OpenAI-compatible request builders; mock provider; editor persistence is downstream evidence only.
Seams under test: direct `createGrowAssembler` calls with hard-coded raw/encoded pairs, `GROW_SYSTEM_PROMPTS` for all four actions, existing shared real-adapter contract harness.
Required evidence: `<`, `>`, `[`, `]`, backslash, CR, and LF echoes -> zero op with accepted/complete; `A > B` -> `A` -> one update; four prompts red then green; both real adapters retain identical instruction/tool contracts; no decode helper or non-condense comparison change.
Non-goals: decoding, repairing, or rewriting model output; heuristic interpretation of literal escape-like text; U+2028/U+2029 additions; prompt or assembler changes outside Grow; paid live calls.
Review focus: exact-echo suppression boundaries; seven independent character cases; encoder reuse and lazy comparison; shortened-text control; shared prompt parity; no output mutation.

## Decisions

Use `text !== child.text && text !== encodeOutlineText(child.text)` only after text exists, so encoding is computed only for a supplied value already known to differ from raw text. Export the existing function rather than duplicating the escape table. Add no decoder.

The prompt states: tool `text` arguments are unencoded plain text; when copying outline text, restore the original characters instead of copying outline escape sequences. This does not prohibit intentional literal backslashes in user text.

Exact-echo precedence is intentional: for current `A > B`, a returned literal `A \x3E B` is always treated as unchanged, even if the model intended that literal string as an edit. The issue's deterministic comparison rule takes precedence over heuristic intent detection.

## Risks / Trade-offs

[The exact-echo rule can suppress a deliberate literal escape-string edit] → Accept and document this bounded ambiguity; any value differing from both representations still updates.
[Prompt non-compliance can still introduce escapes in new or shortened text] → Keep the server rule limited to exact echoes and record that real-model adherence is not measured by unit tests.
