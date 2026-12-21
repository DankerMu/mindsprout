# Design

Change surface: the `layer7-e2e` job of `.github/workflows/ci.yml`. One new `actions/upload-artifact` step, pinned to the same SHA as the existing one (`ea165f8d… # v4.6.2`).

Must preserve: everything "E2E result checking preserves failure and artifact contracts" lists, including:

- the `ui-evidence` step (`if: always()`, its name, its path, `if-no-files-found: ignore`);
- the runtime-report gate;
- job identities, `needs`, permissions, concurrency, and "All checks passed".

Must add: a step with `if: failure()`, name `e2e-failure-artifacts`, path `test-results/`, `if-no-files-found: ignore`, and `retention-days: 7`, which bounds storage for traces nobody reads after a week. It sits after the "Assert zero skipped e2e tests" gate step, next to the `ui-evidence` step, so it fires both when Playwright fails and when the report gate fails.

Governing invariant: a failed E2E job leaves the trace, the screenshot and `error-context.md` of every failed test downloadable from the run; a green job uploads nothing new.

Sibling surfaces:

- `ui-evidence` upload: unchanged and checked in review.
- `native-hmr.yml` and `mutation.yml` uploads: not E2E Playwright, out of scope.
- Playwright `outputDir`: the default `test-results/`, already gitignored.

Secrets: traces hold request headers and bodies of the e2e run. Those carry only e2e session cookies and the mock provider; no paid key exists in that job (decision 0039). The repository is public, so the artifact is downloadable by any signed-in GitHub user, the same access as the job log. The job uses no `secrets.*`, and the e2e keys are fixed strings already in the repository.

Seams under test: the workflow diff, and one deliberate red CI run plus the PR's green run. `pnpm test:guardrails` runs because the Critical Path rule requires it; it does not read `ci.yml`.

Required evidence:

- Throwaway draft PR (CI runs only on `pull_request` and pushes to `main`) where one e2e assertion is made false → E2E job red, artifact `e2e-failure-artifacts` lists `trace.zip`, `test-failed-1.png` and `error-context.md` for that test, and `ui-evidence` is still uploaded in the same run. The draft PR is closed unmerged and its branch deleted.
- The PR's own green run → no `e2e-failure-artifacts` artifact.

Non-goals: classifying the 2026-12-13 failure, which one sample without a trace cannot do; changing `openBlankMap` or the other 新建导图 call sites; retries or timeouts.

Review focus: the step's `if:` and placement; that no existing clause of the workflow changed; the secrets exposure of traces.
