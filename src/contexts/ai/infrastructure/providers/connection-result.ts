import type { ConnectionResult } from '../../application/provider';

export function connectionResult(status: number | undefined): ConnectionResult {
  if (status === undefined) return { result: 'unreachable' };
  if (status === 200) return { result: 'ok' };
  if (status === 401 || status === 403) return { result: 'auth-failed' };
  return { result: 'http-error', status };
}
