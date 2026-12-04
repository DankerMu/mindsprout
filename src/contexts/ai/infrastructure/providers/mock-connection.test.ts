import { expect, it, vi } from 'vitest';
import type { ConnectionCheck } from '../../application/provider';
import { createMockConnectionCheck } from './mock';

it('reports ok without contacting a provider', async () => {
  const fetch = vi.fn(() => {
    throw new Error('unexpected network request');
  });
  vi.stubGlobal('fetch', fetch);
  try {
    const check: ConnectionCheck = createMockConnectionCheck();
    expect(await check(new AbortController().signal)).toStrictEqual({ result: 'ok' });
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
