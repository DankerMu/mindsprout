import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// Public API contract (Pillar 4). An intentional schema change updates BOTH files in the same PR;
// CI never regenerates the snapshot.
describe('OpenAPI contract snapshot', () => {
  const current = readFileSync('schemas/openapi.yaml', 'utf8');

  it('matches schemas/snapshots/openapi.yaml.snapshot byte for byte', () => {
    const snapshot = readFileSync('schemas/snapshots/openapi.yaml.snapshot', 'utf8');

    expect(current).toBe(snapshot);
  });

  it('shares one version-one map with optional layout across read, save and restore', () => {
    const api: unknown = parse(current);
    const envelope = { schema: { $ref: '#/components/schemas/MapEnvelope' } };
    const map = '/api/maps/{id}';
    const restore = map + '/versions/{versionId}/restore';
    const json = ['content', 'application/json'];
    expect(api).toHaveProperty(['paths', map, 'get', 'responses', '200', ...json], envelope);
    expect(api).toHaveProperty(['paths', map, 'put', 'requestBody', ...json], envelope);
    expect(api).toHaveProperty(['paths', restore, 'post', 'responses', '200', ...json], envelope);
    expect(api).toHaveProperty(['paths', map, 'put', 'responses', '400', ...json], {
      schema: { $ref: '#/components/schemas/Error' },
      example: { error: 'invalid-map' },
    });

    const schemas = ['components', 'schemas'];
    expect(api).toHaveProperty([...schemas, 'MapEnvelope'], {
      type: 'object',
      additionalProperties: false,
      required: ['schemaVersion', 'map'],
      properties: {
        schemaVersion: { type: 'integer', const: 1 },
        map: { $ref: '#/components/schemas/MindMap' },
      },
    });
    for (const [name, required] of [
      ['MindMap', ['id', 'title', 'roots', 'createdAt', 'updatedAt']],
      ['MindNode', ['id', 'text', 'children']],
      ['MapVersionSummary', ['id', 'createdAt', 'nodeCount']],
    ] as const) {
      expect(api).toHaveProperty([...schemas, name, 'additionalProperties'], false);
      expect(api).toHaveProperty([...schemas, name, 'required'], required);
      if (name !== 'MindMap')
        expect(api).not.toHaveProperty([...schemas, name, 'properties', 'layout']);
    }
    expect(api).toHaveProperty([...schemas, 'MindMap', 'properties', 'layout'], {
      type: 'string',
      enum: ['LR', 'TB', 'BOTH'],
      description: expect.stringContaining('Omission means LR') as unknown,
    });
  });
});
