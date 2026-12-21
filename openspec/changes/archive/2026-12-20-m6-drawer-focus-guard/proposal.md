# Proposal

## Why

`m6-ui-foundation` built the phone-width chat and note drawers on Base UI's non-modal portalled popup (PR #842 chat, PR #843 note; Epic #659). In Chromium, a Tab press from the drawer's last control stops once on Base UI's invisible `aria-hidden` focus guard, then leaves the page, before focus returns to the header row. Focus never reaches the canvas.

The `responsive-viewing` requirement "Chat and note are modal full-width drawers, one at a time" says Tab and Shift+Tab move focus among the drawer, the header row and the notice only, so the shipped drawer does not meet it. PR #842 found no way to remove the guard:

- Base UI offers no prop for it.
- Rendering without a portal throws `Dialog.Portal is missing`.
- `modal="trap-focus"` keeps focus out of the header row, which the same requirement says stays operable.

On 2026-12-20 the owner accepted the deviation and chose to change the spec rather than the code (issue #861).

## What Changes

- **Modified `responsive-viewing`.** In the drawer requirement, the Focus clause and the scenario "Focus moves into the drawer and stays off the canvas" allow at most one stop on the invisible focus guard per pass through the tab order, in either direction. Nothing else in the requirement changes. Focus still never reaches the canvas area outside the drawer.

The existing e2e walk (`e2e/support/tab-walk.ts` `expectContainedTab`) already asserts this bound. No source or test changes.

## Impact

- Specs: `responsive-viewing` only.
- Code and tests: none.
