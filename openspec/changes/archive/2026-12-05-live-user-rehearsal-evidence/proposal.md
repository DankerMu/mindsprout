# Proposal

## Why

The user-provider rehearsal redacts raw failures correctly, but a cleanup or screenshot failure can replace the primary fixed phase label. Its reusable success-screenshot path also lets an earlier image look like current evidence after a failed run. These are P2 test diagnostics and evidence-lifecycle defects; production provider behavior is unaffected.

## What Changes

- Preserve primary and cleanup fixed phase labels together without restoring raw errors, causes or configuration values.
- Retire the reusable success-screenshot filename. Publish a run-specific image and print its path only after primary work, cleanup and final request-count assertions all pass.
- Add a mock-only `screenshot` rehearsal failure mode and synchronize the existing selector guardrail, including real-mode refusal.
- Prove combined failures, screenshot failure and success-then-failure evidence freshness with zero configuration-value disclosure.

## Capabilities

### Modified Capabilities

- `ai-live-acceptance`: adds truthful rehearsal diagnostics and success-only evidence-publication requirements.

## Impact

- `e2e/ai-live-user-provider.spec.ts`
- `scripts/test-guardrails.sh` (existing rehearsal-selector assertions only)
- No production runtime, provider/settings behavior, API, dependency or unrelated E2E artifact changes.

## Issue #428 slice triage

Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (expanded: error precedence and evidence-file publication semantics, although the implementation is one spec plus its direct guardrail)
Blast radius: incorrect failure precedence hides the acceptance stage; incorrect artifact lifecycle presents stale or failed-run evidence as current success; raw errors could reintroduce secret disclosure
Selected risk packs: Error handling / fixed diagnostics; File publication / stale artifacts; Secrets / non-disclosure; Verification evidence / regressions
Evidence floor: combined primary+cleanup failure names both fixed labels; an armed primary+screenshot failure preserves the primary label and publishes nothing; cleanup-only failure and a genuine extra-probe final-count mismatch each publish nothing; standalone screenshot failure has only a fixed evidence-capture label; a successful run publishes one unique post-clear image after final assertions, and subsequent failed runs print no current evidence path or new image; the reusable path is retired; all selector values remain mock-only, all existing rehearsal/preflight/secrecy checks and guardrails pass without a real key.
