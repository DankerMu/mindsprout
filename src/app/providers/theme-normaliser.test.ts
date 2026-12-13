import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { THEME_NORMALISER_SCRIPT } from './theme-normaliser';

// The script runs as an inline <script> in the page head, before next-themes reads the stored
// choice (spec theme "An unknown stored choice follows the system"). It is executed here as the
// browser would: as source text, against a localStorage stand-in.

function storageHolding(entries: Record<string, string>) {
  const store = new Map(Object.entries(entries));
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

function runScript(localStorage: unknown): void {
  runInNewContext(THEME_NORMALISER_SCRIPT, { localStorage });
}

describe('theme storage normaliser', () => {
  it.each(['light', 'dark', 'system'])('keeps the stored choice %s', (choice) => {
    const storage = storageHolding({ theme: choice });
    runScript(storage);
    expect(storage.store.get('theme')).toBe(choice);
  });

  it.each(['purple', 'not a theme', '', 'Dark', ' dark'])(
    'removes the unknown stored value %j so the page follows the system',
    (value) => {
      const storage = storageHolding({ theme: value, other: 'kept' });
      runScript(storage);
      expect(storage.store.has('theme')).toBe(false);
      expect(storage.store.get('other')).toBe('kept');
    },
  );

  it('leaves a browser with no stored choice untouched', () => {
    const storage = storageHolding({ other: 'kept' });
    runScript(storage);
    expect([...storage.store]).toStrictEqual([['other', 'kept']]);
  });

  // An exception escaping an inline script is an uncaught console error on every page load.
  it('reads nothing and lets the page load on when the browser blocks storage', () => {
    const attempts: string[] = [];
    const blocked = {
      getItem: (key: string) => {
        attempts.push(key);
        throw new Error('SecurityError: storage is disabled');
      },
    };
    const context: { localStorage: unknown; completed?: boolean } = { localStorage: blocked };
    runInNewContext(`${THEME_NORMALISER_SCRIPT};completed=true`, context);
    expect(attempts).toStrictEqual(['theme']);
    expect(context.completed).toBe(true);
  });
});
