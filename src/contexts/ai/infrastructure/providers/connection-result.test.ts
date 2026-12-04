import { describe, expect, it } from 'vitest';
import type { ConnectionResult } from '../../application/provider';
import { connectionResult } from './connection-result';

describe('provider connection result', () => {
  it.each<[number | undefined, ConnectionResult]>([
    [undefined, { result: 'unreachable' }],
    [200, { result: 'ok' }],
    [201, { result: 'http-error', status: 201 }],
    [401, { result: 'auth-failed' }],
    [403, { result: 'auth-failed' }],
    [404, { result: 'http-error', status: 404 }],
    [500, { result: 'http-error', status: 500 }],
  ])('maps HTTP status %s to a fixed public result', (status, expected) => {
    expect(connectionResult(status)).toStrictEqual(expected);
  });
});
