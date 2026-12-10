import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AccountServices from '@/app/server/account-services';
import { UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';

const mocks = vi.hoisted(() => ({ mapsForUser: vi.fn(), get: vi.fn() }));
vi.mock('@/app/server/account-services', async (importOriginal) => ({
  ...(await importOriginal<typeof AccountServices>()),
  mapsForUser: mocks.mapsForUser,
}));

import { ownsMap } from './map-ownership';

beforeEach(() => {
  mocks.mapsForUser.mockReturnValue({ get: mocks.get });
});
afterEach(() => {
  vi.resetAllMocks();
});

describe('ownsMap', () => {
  it.each([
    ['a stored map', { id: 'map-id' }, true],
    ['an absent or foreign map', undefined, false],
  ])('reads %s as the signed-in user', async (_name, stored, owned) => {
    mocks.get.mockResolvedValue(stored);

    await expect(ownsMap('user-id', 'map-id')).resolves.toBe(owned);
    expect(mocks.mapsForUser).toHaveBeenCalledExactlyOnceWith('user-id');
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith('map-id');
  });

  it('counts a newer-schema map as owned', async () => {
    mocks.get.mockRejectedValue(new UnsupportedSchemaVersionError(2, 1));

    await expect(ownsMap('user-id', 'future')).resolves.toBe(true);
  });

  it('propagates any other failure', async () => {
    const failure = new Error('database down');
    mocks.get.mockRejectedValue(failure);

    await expect(ownsMap('user-id', 'map-id')).rejects.toBe(failure);
  });
});
