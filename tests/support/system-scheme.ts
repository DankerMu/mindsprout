import { act } from '@testing-library/react';
import { vi } from 'vitest';

// A system colour-scheme setting and a viewport width a jsdom test can change while the page is
// open, for the theme provider, the theme switch and the narrow editor layout (design D13).
// next-themes 0.4.6 subscribes to the scheme with addListener/removeListener; the narrow query is
// read through addEventListener/removeEventListener('change'). Any other query throws. The caller
// restores the global with vi.unstubAllGlobals().

const DARK_QUERY = '(prefers-color-scheme: dark)';
// Tailwind's `sm` breakpoint, 40rem (640 px), the one breakpoint of design D13.
const NARROW_QUERY = '(width < 40rem)';
type Scheme = 'light' | 'dark';
type Listener = (event: { matches: boolean }) => void;

function mediaList(query: string, matches: boolean) {
  const listeners = new Set<Listener>();
  const list = {
    matches,
    media: query,
    addListener: (listener: Listener) => listeners.add(listener),
    removeListener: (listener: Listener) => listeners.delete(listener),
    addEventListener: (_type: 'change', listener: Listener) => listeners.add(listener),
    removeEventListener: (_type: 'change', listener: Listener) => listeners.delete(listener),
  };
  return {
    list,
    set(to: boolean) {
      list.matches = to;
      act(() => {
        for (const listener of listeners) listener({ matches: to });
      });
    },
  };
}

export function systemScheme(initial: Scheme, narrow = false) {
  const dark = mediaList(DARK_QUERY, initial === 'dark');
  const width = mediaList(NARROW_QUERY, narrow);
  vi.stubGlobal('matchMedia', (query: string) => {
    if (query === DARK_QUERY) return dark.list;
    if (query === NARROW_QUERY) return width.list;
    throw new Error(`unexpected media query ${query}`);
  });
  return {
    change(to: Scheme) {
      dark.set(to === 'dark');
    },
    // Crosses the 640 px breakpoint: true below it.
    resize(toNarrow: boolean) {
      width.set(toNarrow);
    },
  };
}
