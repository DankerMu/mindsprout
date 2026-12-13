import { act, render, screen } from '@testing-library/react';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { ThemeProvider } from './ThemeProvider';
import { THEME_NORMALISER_SCRIPT } from './theme-normaliser';

// Spec theme: "The theme follows the system by default", "The choice is remembered in the
// browser", "An unknown stored choice follows the system". The class on <html> is what the
// tokens of globals.css switch on.

failOnConsoleNoise();

const DARK_QUERY = '(prefers-color-scheme: dark)';
type Scheme = 'light' | 'dark';
type Listener = (event: { matches: boolean }) => void;

// A system colour-scheme setting the test can change while the page is open. next-themes 0.4.6
// subscribes with addListener/removeListener.
function systemScheme(initial: Scheme) {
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

// The page order: the head's normaliser runs before the provider reads the stored choice.
function loadPage() {
  runInNewContext(THEME_NORMALISER_SCRIPT, { localStorage: window.localStorage });
  render(
    <ThemeProvider>
      <p>page content</p>
    </ThemeProvider>,
  );
}

const rootClasses = () => [...document.documentElement.classList];

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute('class');
  document.documentElement.removeAttribute('style');
});

describe('ThemeProvider', () => {
  // [stored choice, system setting, class on <html>]; unknown values meet the normaliser first.
  it.each([
    [null, 'dark', 'dark'],
    [null, 'light', 'light'],
    ['dark', 'light', 'dark'],
    ['light', 'dark', 'light'],
    ['system', 'dark', 'dark'],
    ['purple', 'dark', 'dark'],
    ['not a theme', 'dark', 'dark'],
    ['', 'dark', 'dark'],
  ] as const)('stored %j on a %s system shows the %s theme', (stored, system, expected) => {
    if (stored !== null) localStorage.setItem('theme', stored);
    systemScheme(system);
    loadPage();
    expect(rootClasses()).toStrictEqual([expected]);
    expect(screen.getByText('page content')).toBeTruthy();
  });

  it('applies a system change while the page is open, without a reload', () => {
    const system = systemScheme('light');
    loadPage();
    expect(rootClasses()).toStrictEqual(['light']);
    system.change('dark');
    expect(rootClasses()).toStrictEqual(['dark']);
  });
});
