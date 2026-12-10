import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { walkForest } from './forest-walk';

const testNodeSchema = z.strictObject({ id: z.string().min(1), children: z.array(z.unknown()) });

function node(id: string, children: unknown[] = []): { id: string; children: unknown[] } {
  return { id, children };
}

function walkRecordingVisits(roots: unknown[]) {
  const visited: string[] = [];
  const result = walkForest(roots, testNodeSchema, (visitedNode) => {
    visited.push(visitedNode.id);
  });
  return { result, visited };
}

describe('walkForest', () => {
  it('visits every node in document order across roots and returns the forest ids', () => {
    const roots = [node('a', [node('b', [node('d')]), node('c')]), node('e')];

    const { result, visited } = walkRecordingVisits(roots);

    expect(visited).toStrictEqual(['a', 'b', 'd', 'c', 'e']);
    expect(result).toStrictEqual({ ok: true, ids: new Set(['a', 'b', 'c', 'd', 'e']) });
  });

  it('hands the visit the parsed node with its children', () => {
    const seen: unknown[] = [];

    walkForest([node('a', [node('b')])], testNodeSchema, (visitedNode) => seen.push(visitedNode));

    expect(seen).toStrictEqual([node('a', [node('b')]), node('b')]);
  });

  it('works without a visit', () => {
    expect(walkForest([node('a', [node('b')])], testNodeSchema)).toStrictEqual({
      ok: true,
      ids: new Set(['a', 'b']),
    });
  });

  it('returns an empty id set for an empty forest', () => {
    expect(walkRecordingVisits([])).toStrictEqual({
      result: { ok: true, ids: new Set() },
      visited: [],
    });
  });

  it.each<[string, unknown[], string[]]>([
    ['a null root', [null], []],
    ['a root failing the node schema', [{ id: 'a', children: [], extra: true }], []],
    ['an empty id', [node('a', [node('')])], ['a']],
    ['non-array children', [node('a', [{ id: 'b', children: {} }])], ['a']],
    ['a null child before a valid sibling', [node('a', [null, node('b')])], ['a']],
  ])('stops at %s and reports a bad node', (_label, roots, expectedVisits) => {
    expect(walkRecordingVisits(roots)).toStrictEqual({
      result: { ok: false, reason: 'node' },
      visited: expectedVisits,
    });
  });

  it.each<[string, unknown[], string[]]>([
    ['across roots', [node('a', [node('b')]), node('c', [node('b')])], ['a', 'b', 'c']],
    ['within a tree', [node('a', [node('b'), node('a')])], ['a', 'b']],
  ])('stops at a duplicate id %s and reports it', (_label, roots, expectedVisits) => {
    expect(walkRecordingVisits(roots)).toStrictEqual({
      result: { ok: false, reason: 'duplicate' },
      visited: expectedVisits,
    });
  });

  it('walks a 20000-level chain without consuming the call stack', () => {
    let chain = node('node-19999');
    for (let level = 19_998; level >= 0; level -= 1) chain = node(`node-${String(level)}`, [chain]);

    const { result, visited } = walkRecordingVisits([chain]);

    expect(visited).toHaveLength(20_000);
    expect(visited.at(-1)).toBe('node-19999');
    expect(result.ok && result.ids.size).toBe(20_000);
  });
});
