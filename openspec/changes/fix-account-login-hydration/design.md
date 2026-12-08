# Design

## Context

`CredentialsForm` deliberately retains a native POST action until its mount effect marks the form `data-hydrated="true"`. The failing trace captured a click before that attribute existed, a `/native-auth/login` POST at monotonic time 8585 ms, and a 303 to `/login?native=1...`; the final form later carried `data-hydrated="true"`. Thus the product fallback worked as specified and the test submitted too early.

`e2e/m2-acceptance.spec.ts` already establishes the canonical browser-login pattern: locate the named form, await `data-hydrated="true"`, then fill and click. `e2e/support/credential-hydration.ts` provides deterministic Scheduler control, and the native spec separately covers intentional early submission.

## Goals / Non-Goals

**Goals:**

- Synchronize all four account-auth helper call sites through one wait in their existing helper.
- Retain strict session-binding, response-noise, and native-fallback assertions.

**Non-Goals:**

- No changes to `CredentialsForm`, authentication routes, native fallback, timeout values, retries, or test selection.
- No shared-helper refactor beyond the minimal synchronization fix.

## Decisions

1. **Wait on the existing hydration marker before any field mutation.** This exactly matches the proven M2 helper and prevents both early input and early native submission. A blind sleep or response retry would hide rather than remove the race.
2. **Keep the fix inside the existing account-auth login helper.** All affected same-document and new-tab account transitions use it; intentional native tests do not. A production change would weaken the required no-JavaScript behavior.
3. **Use the reproduced focused test as the red loop and repeat it after the fix.** The pre-fix command failed one of ten iterations with a retained trace; post-fix both transition variants must pass ten repetitions. The existing M2 controlled-hydration test supplies deterministic boundary coverage, while native tests prove the fallback remains intact.

## Risks / Trade-offs

- [Waiting on the wrong form could deadlock or synchronize a different surface] → Locate the form by its accessible name `登录`, exactly as the existing M2 helper does, and retain the final `session-username` assertion.
- [Repeated green runs alone cannot prove the race is impossible] → Preserve and run the deterministic Scheduler-held hydration test as complementary evidence; do not claim repetition proves more than sampled stability.

## Migration Plan

Test-only patch; revert the helper assertion and spec delta together to roll back. No deployment or data migration.
