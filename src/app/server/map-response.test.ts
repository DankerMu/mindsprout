import { afterEach, expect, it, vi } from 'vitest';
import { type MindMap, UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';

const { errorLog } = vi.hoisted(() => ({ errorLog: vi.fn() }));
vi.mock('@/shared/logger', () => ({ logger: { error: errorLog } }));

import { mapFailureResponse, mapResponse } from './map-response';

afterEach(() => vi.resetAllMocks());

const map: MindMap = { id: 'm', title: '计划', createdAt: 'c', updatedAt: 'u', roots: [] };
const fail = (error: unknown) => () => mapFailureResponse('map.test.failed', error);
const CONFLICT = '{"error":"unsupported-schema-version","found":7}';

it.each([
  ['a map', () => mapResponse(map), 200, JSON.stringify({ schemaVersion: 1, map })],
  ['no map', () => mapResponse(undefined), 404, '{"error":"not-found"}'],
  ['a newer schema', fail(new UnsupportedSchemaVersionError(7, 1)), 409, CONFLICT],
  ['a failure', fail(new Error('database-secret')), 500, '{"error":"internal"}'],
])('answers %s with %i, logging only a failure', async (_label, respond, status, body) => {
  const response = respond();
  expect([response.status, await response.text()]).toStrictEqual([status, body]);
  expect(response.headers.get('content-type')).toBe('application/json');
  const logged = status === 500 ? [[{ event: 'map.test.failed', errorName: 'Error' }]] : [];
  expect(errorLog.mock.calls).toStrictEqual(logged);
});
