# Proposal

## Why

The existing non-multiline `/^\d+$/` validator already rejects `1` followed by LF, CR, U+2028, or U+2029. The gap is missing regression coverage for that contract and its field-only, redacted error behavior; no runtime defect is present.

## What Changes

- Add four labeled characterization cases for the already-enforced trailing-terminator rejection.
- Clarify the existing `ai-daily-quota` requirement with the exact terminator scenario and redaction expectations.
- Make no production code, regex, runtime configuration, route, ledger, or dependency change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ai-daily-quota`: document the existing digits-only behavior for trailing line terminators; no runtime requirement is introduced.

## Impact

`src/shared/env.test.ts` and the `ai-daily-quota` specification only. `src/shared/env.ts` remains unchanged. Design is omitted at fixture level `none`.

## Fixture Triage

Issue type: test
Fixture level: none
Upstream suggested level: absent (override: executed tests disproved the runtime defect; only characterization coverage and contract clarification remain)
Blast radius: a misleading test could codify the wrong error or redaction contract; runtime behavior is untouched
Selected risk packs: Config / project setup; Schema / columns / units / field names; Auth / permissions / secrets; Resource limits / large input / discovery; Legacy compatibility / examples; Error handling / rollback / partial outputs; Documentation / migration notes
Evidence floor: all four named cases pass against the unchanged validator; focused owning-file tests and strict OpenSpec validation pass; red/green is not applicable to characterization tests
