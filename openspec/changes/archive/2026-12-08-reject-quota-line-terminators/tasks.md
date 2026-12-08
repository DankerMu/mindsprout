# Tasks

## Risk Packs

- Not selected — Public API / CLI / script entry: no public or runtime entrypoint changes.
- Selected — Config / project setup: task 1.1 characterizes the existing production quota format without changing it.
- Not selected — File IO / path safety / overwrite: no files, paths, or writes change at runtime.
- Selected — Schema / columns / units / field names: task 1.1 asserts `EnvConfigError.fields` exactly `['AI_DAILY_QUOTA']`.
- Selected — Auth / permissions / secrets: task 1.1 requires raw and JSON-escaped input redaction in messages and serialized errors.
- Not selected — Concurrency / shared state / ordering: the added tests exercise synchronous pure validation only.
- Selected — Resource limits / large input / discovery: task 1.1 covers strict quota configuration while leaving quota accounting untouched.
- Selected — Legacy compatibility / examples: task 1.2 retains every existing valid/invalid value and fixed error message in the same owning-file run.
- Selected — Error handling / rollback / partial outputs: task 1.1 requires typed failure with no value leakage; no partial state exists.
- Not selected — Release / packaging / dependency compatibility: no dependency, package, release, or lockfile changes.
- Selected — Documentation / migration notes: task 2.1 validates clarification of the already-enforced contract; no operator migration is needed.

## 1. Characterization Coverage

- [x] 1.1 Add labeled `1`-plus-LF/CR/U+2028/U+2029 tests to `src/shared/env.test.ts`; assert `EnvConfigError`, fields exactly `['AI_DAILY_QUOTA']`, fixed-message preservation, and absence of raw and JSON-escaped values from message and serialization. Their green result against the unchanged validator is expected and disproves the reported runtime defect; do not manufacture a red run or edit production code.
- [x] 1.2 Run `pnpm vitest run src/shared/env.test.ts` after the final test edit; verify all four new cases plus existing valid, invalid, default, conversion, and error-contract cases pass. Red/green is not applicable because these are characterization tests for existing behavior.

## 2. Contract Clarification

- [x] 2.1 Keep the trailing-terminator scenario in the `ai-daily-quota` delta and run `openspec validate reject-quota-line-terminators --strict --no-interactive`; verify the requirement preserves defaulting, valid values, field naming, and redaction without describing a production behavior change.
