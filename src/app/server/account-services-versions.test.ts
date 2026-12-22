import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// versionsForUser hands a signed-in user the store's versions port over the one lazy account pool,
// as mapsForUser hands out the map repository. Kept apart from account-services.test.ts, which is
// at the max-lines limit; the other account adapters are real, as constructing one runs no query.
const mocks = vi.hoisted(() => ({
  sql: {},
  postgres: vi.fn(),
  store: vi.fn(),
  forUser: vi.fn(),
  versionsForUser: vi.fn(),
}));
vi.mock('postgres', () => ({ default: mocks.postgres }));
vi.mock('@/contexts/account/infrastructure/map-store', () => ({ PostgresMapStore: mocks.store }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('DATABASE_URL', 'postgres://app:local@localhost/accounts');
  vi.stubEnv('PROVIDER_KEY_ENCRYPTION_SECRET', undefined);
  mocks.postgres.mockReturnValue(mocks.sql);
  mocks.store.mockImplementation(function () {
    return { forUser: mocks.forUser, versionsForUser: mocks.versionsForUser };
  });
});
afterEach(() => vi.unstubAllEnvs());

it('hands each user their own versions port from the map store on the shared pool', async () => {
  const { mapsForUser, versionsForUser } = await import('./account-services');
  expect(mocks.postgres).not.toHaveBeenCalled();
  const [alice, bob] = [{ list: vi.fn() }, { list: vi.fn() }];
  mocks.versionsForUser.mockReturnValueOnce(alice).mockReturnValueOnce(bob);
  expect(versionsForUser('alice-id')).toBe(alice);
  mapsForUser('alice-id');
  expect(versionsForUser('bob-id')).toBe(bob);
  expect(mocks.versionsForUser.mock.calls).toEqual([['alice-id'], ['bob-id']]);
  expect(mocks.forUser).toHaveBeenCalledExactlyOnceWith('alice-id');
  expect(mocks.postgres).toHaveBeenCalledExactlyOnceWith(
    'postgres://app:local@localhost/accounts',
    { max: 5 },
  );
  expect(mocks.store).toHaveBeenCalledExactlyOnceWith(mocks.sql);
});
