# Design

## Context

`runStep` currently throws a fixed error immediately. JavaScript `finally` replaces that pending primary error if cleanup or the stable-path screenshot also fails. The screenshot runs before final request-count assertions and reuses one path across runs. Existing `fill`, `post-save` and `cleanup-navigation` rehearsals plus the real/unknown selector guardrails are the regression controls.

## Goals / Non-Goals

**Goals:**

- Report every failed phase with safe fixed labels while always attempting cleanup.
- Make success evidence unique to one run and publish it only after every acceptance assertion succeeds.
- Preserve all existing secrecy, collection, provider-call and cleanup contracts.

**Non-Goals:**

- No raw cause/message preservation, production change, paid run, unrelated screenshots or permanent evidence files in git.
- No second diagnostic helper or new public test interface beyond the existing rehearsal selector.

## Decisions

### D1. Return fixed failures and report them as one ordered set

Change `runStep` to return a fixed `${label} failed` string instead of throwing. Configuration runs first; generation runs only when configuration succeeded. Cleanup still runs from `finally` and the request listener is still removed. Join the present primary and cleanup labels in execution order and throw one new `Error` containing only those labels. This preserves dual-failure diagnosis without retaining any original object or message.

### D2. Publish unique evidence only after complete success

Generate a fresh UUID-based path under `.run/ui-evidence/` for each invocation. After cleanup, throw any phase failures, then assert exactly one connection test and one generation. Only when those assertions pass may the mock-only success branch create the directory, capture the image and print `evidence: <run-specific-path>`.

A `screenshot` selector value closes the page immediately before the real screenshot call, producing a genuine capture failure that `runStep` converts to `rehearsal evidence capture failed`. `post-save-screenshot` arms the same capture failure after a primary failure; correct control flow skips capture, so the primary label survives with no evidence-capture label or image. Any primary/cleanup/final-assertion failure skips publication. Real mode rejects every selector value as before.

`cleanup-only` aborts only cleanup navigation after otherwise successful work, leaving one saved configuration as proof of the path. `extra-probe` performs a second mock-only connection Test, then otherwise successful generation/cleanup, producing a genuine final `connectionTests === 2` mismatch and no image. It never runs in real mode and cannot add a paid call.

The old fixed filename is no longer written or printed. Historical files are not deleted by the spec; they have no current-success path or output reference.

### D3. Verify the observable matrix with the real CLI

- `post-save`: only `provider configuration failed`, cleanup `settings:null`, no image publication.
- `cleanup-navigation`: both configuration and cleanup labels, zero configuration values and no image publication.
- `post-save-screenshot`: the primary label survives, no capture label/path/image appears, and armed capture would fail if incorrectly attempted.
- `cleanup-only`: only the cleanup label after successful primary work; no image and one saved configuration remains.
- `extra-probe`: genuine final count 2≠1 after otherwise successful work/cleanup; no image or evidence path.
- `screenshot`: only the fixed evidence-capture label after successful work/cleanup/assertions, with no published path.
- Normal rehearsal: one unique `evidence:` path exists, captured after Clear and final counts.
- Every later failed run prints no evidence path and creates no new image; the earlier run's path is not referenced as current.
- Existing preflights, fill failure, selector refusals, guardrails and static checks stay green. Update only the direct selector expectations in `scripts/test-guardrails.sh`.

## Risks / Trade-offs

- [Unique files accumulate locally] → They remain gitignored run evidence; the spec no longer overwrites a known-good image, which is the explicit freshness trade-off.
- [Joined labels lose the original stack] → Required secrecy is preserved; phase order identifies the failing stages without unsafe causes.
- [Screenshot-mode page close affects Playwright teardown] → It occurs only after successful cleanup/assertions, with automatic ARIA capture already disabled for this spec.
