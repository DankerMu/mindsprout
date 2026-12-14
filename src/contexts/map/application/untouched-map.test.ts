import { describe, expect, it } from 'vitest';
import type { MindMap, MindNode } from '../domain/types';
import { isUntouchedMap, NEW_MAP_TITLE } from './untouched-map';

const ROOT: MindNode = { id: 'root', text: '新导图', children: [] };

function mapWith(fields: Partial<MindMap> = {}, root: Partial<MindNode> = {}): MindMap {
  return {
    id: 'm',
    title: '新导图',
    createdAt: '2026-11-05T10:00:00.000Z',
    updatedAt: '2026-11-05T10:00:00.000Z',
    roots: [{ ...ROOT, ...root }],
    ...fields,
  };
}

describe('NEW_MAP_TITLE', () => {
  it('is the title the library gives a new map', () => {
    expect(NEW_MAP_TITLE).toBe('新导图');
  });
});

describe('isUntouchedMap', () => {
  it('accepts a map exactly as the library creates it', () => {
    expect(isUntouchedMap(mapWith())).toBe(true);
  });

  it.each<[string, MindMap]>([
    ['a renamed map', mapWith({ title: '读书笔记' })],
    [
      'a root with a child',
      mapWith({}, { children: [{ id: 'child', text: '子节点', children: [] }] }),
    ],
    [
      'a floating root',
      mapWith({
        roots: [ROOT, { id: 'floating', text: '浮动', position: { x: 1, y: 2 }, children: [] }],
      }),
    ],
    ['an edited root text', mapWith({}, { text: '我的想法' })],
    ['a root note', mapWith({}, { note: '备注' })],
    ['a root colour', mapWith({}, { color: 'blue' })],
  ])('rejects %s', (_case, map) => {
    expect(isUntouchedMap(map)).toBe(false);
  });

  it('rejects a map without a primary root', () => {
    expect(isUntouchedMap(mapWith({ roots: [] }))).toBe(false);
  });

  it('ignores whether the root is collapsed, since a childless root shows no change', () => {
    expect(isUntouchedMap(mapWith({}, { collapsed: true }))).toBe(true);
  });
});
