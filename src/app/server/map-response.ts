import { type MindMap, UnsupportedSchemaVersionError } from '@/contexts/account/acl/map';
import { logFailure } from '@/shared/failure-log';

// The answers of a route that hands out one stored map: `GET /api/maps/{id}` and the version
// restore answer the same body for the same outcome of their store call (design D8).
export function mapResponse(map: MindMap | undefined): Response {
  if (map === undefined) return Response.json({ error: 'not-found' }, { status: 404 });
  return Response.json({ schemaVersion: 1, map });
}

// A newer stored schema version is the 409 with `found`, not a failure, so it is not logged.
export function mapFailureResponse(failureEvent: string, error: unknown): Response {
  if (error instanceof UnsupportedSchemaVersionError) {
    return Response.json(
      { error: 'unsupported-schema-version', found: error.found },
      { status: 409 },
    );
  }
  logFailure(failureEvent, error);
  return Response.json({ error: 'internal' }, { status: 500 });
}
