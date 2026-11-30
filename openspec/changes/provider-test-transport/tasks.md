# Tasks: provider-test-transport

## 1. Issue #328: share the generic provider test helpers

- [x] 1.1 Record the baseline:
  - the verbose case list of the three provider test files;
  - per-file coverage for `src/contexts/ai/infrastructure/providers/*.ts`, from the full `pnpm test:unit`.
- [x] 1.2 Add `tests/support/provider-transport.ts`, with the interface in the proposal.
- [x] 1.3 In `anthropic.test.ts`, `openai-compatible.test.ts`, `mock.test.ts` and `provider-contract.ts`:
  - delete the local copies and import the shared helpers. OpenAI-compatible also imports `type SentRequest`; only mock imports `ROOT_ID`.
  - adapt only the call sites: `sentAt(wire.sent, n)`, `url.href` at OpenAI-compatible `:294` and `:311`, `request(TOPIC, …)`, the extra `respond` argument, and `Call` → `ToolCall`.
- [x] 1.4 Run bite proofs 1–3 from the proposal, then revert them.
- [x] 1.5 Verify against the proposal's evidence floor, and record the before/after case lists, the coverage tables, the `expect(` diff list and the measured diff size for the PR. Add the `diff-limit-exempt` label, with its justification.
