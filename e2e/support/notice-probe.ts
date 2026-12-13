// The live specs' in-page notice probe: true exactly when a visible element with role="alert" holds,
// at any depth, a visible control whose accessible name is 关闭提示 — what their
// `getByRole('alert').filter({ has: getByRole('button', { name: '关闭提示' }) })` locator matches.
// The name is computed simply: aria-labelledby text, else a non-blank aria-label, else the trimmed
// text. Pure strings with no imports, so the user live spec's module evaluation stays side-effect
// free; e2e/notice-probe.spec.ts proves this exact expression against a rendered notice.
export const NOTICE_PROBE = `([...document.querySelectorAll('[role="alert"]')].some((alert) =>
  [...alert.querySelectorAll('button, [role="button"]')].some((control) => {
    const referenced = (control.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    const label = (control.getAttribute('aria-label') ?? '').trim();
    const name = referenced || label || (control.textContent ?? '').trim();
    return name === '关闭提示' && alert.checkVisibility() && control.checkVisibility();
  }),
))`;

// The condition timed() waits for in both live specs: the step is ready, or a notice is shown.
export function readyOrNotice(ready: string): string {
  return `(${ready}) || (${NOTICE_PROBE})`;
}
