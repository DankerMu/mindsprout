import { act } from '@testing-library/react';
import { vi } from 'vitest';

// A system colour-scheme setting a jsdom test can change while the page is open, for the theme
// provider and the theme switch. next-themes 0.4.6 subscribes with addListener/removeListener.
// The caller restores the global with vi.unstubAllGlobals().

const DARK_QUERY = '(prefers-color-scheme: dark)';
type Scheme = 'light' | 'dark';
type Listener = (event: { matches: boolean }) => void;

export function systemScheme(initial: Scheme) {
  const listeners = new Set<Listener>();
  const list = {
    matches: initial === 'dark',
    media: DARK_QUERY,
    addListener: (listener: Listener) => listeners.add(listener),
    removeListener: (listener: Listener) => listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', (query: string) => {
    if (query !== DARK_QUERY) throw new Error(`unexpected media query ${query}`);
    return list;
  });
  return {
    change(to: Scheme) {
      list.matches = to === 'dark';
      act(() => {
        for (const listener of listeners) listener({ matches: list.matches });
      });
    },
  };
}
