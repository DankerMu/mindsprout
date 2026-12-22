import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ColorToken, MindMap, MindNode } from '../../map/domain/types';
import type { ExportColor, ExportNode } from '../domain/read-model';
import { toReadModel } from './map';

function mapOf(roots: MindNode[]): MindMap {
  return {
    id: 'm1',
    title: '年度阅读',
    roots,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
}

function keysOf(nodes: readonly ExportNode[]): string[][] {
  return nodes.flatMap((node) => [Object.keys(node).sort(), ...keysOf(node.children)]);
}

describe('toReadModel', () => {
  it("keeps the read model's colour equal to the map's ColorToken", () => {
    expectTypeOf<ExportColor>().toEqualTypeOf<ColorToken>();
  });

  it('turns the map-to-read-model scenario into one tree per root', () => {
    // map-export "Map to read model".
    const map = mapOf([
      {
        id: 'r1',
        text: '想法',
        note: '备注',
        color: 'red',
        collapsed: true,
        children: [{ id: 'c1', text: '甲', children: [] }],
      },
      { id: 'f1', text: '灵感', position: { x: 300, y: 200 }, children: [] },
    ]);

    expect(toReadModel(map)).toStrictEqual([
      {
        id: 'r1',
        title: '想法',
        note: '备注',
        color: 'red',
        children: [{ id: 'c1', title: '甲', children: [] }],
      },
      { id: 'f1', title: '灵感', children: [] },
    ]);
  });

  it('carries every node of a collapsed subtree with its notes and colours', () => {
    // map-export "Collapsed nodes are exported": 文学 is collapsed and has four descendants.
    const map = mapOf([
      {
        id: 'root',
        text: '读书计划',
        note: '每月读两本。',
        children: [
          {
            id: 'lit',
            text: '文学',
            collapsed: true,
            color: 'blue',
            children: [
              {
                id: 'huo',
                text: '《活着》',
                note: '余华著。\n读后写一篇短评。',
                collapsed: true,
                children: [{ id: 'review', text: '短评', color: 'green', children: [] }],
              },
              {
                id: 'wei',
                text: '《围城》',
                children: [{ id: 'qian', text: '钱钟书', collapsed: false, children: [] }],
              },
            ],
          },
          { id: 'classic', text: '1. 重读 *经典* <草稿> & "笔记"', children: [] },
        ],
      },
    ]);

    expect(toReadModel(map)).toStrictEqual([
      {
        id: 'root',
        title: '读书计划',
        note: '每月读两本。',
        children: [
          {
            id: 'lit',
            title: '文学',
            color: 'blue',
            children: [
              {
                id: 'huo',
                title: '《活着》',
                note: '余华著。\n读后写一篇短评。',
                children: [{ id: 'review', title: '短评', color: 'green', children: [] }],
              },
              {
                id: 'wei',
                title: '《围城》',
                children: [{ id: 'qian', title: '钱钟书', children: [] }],
              },
            ],
          },
          { id: 'classic', title: '1. 重读 *经典* <草稿> & "笔记"', children: [] },
        ],
      },
    ]);
  });

  it('puts the primary tree first and the floating roots in roots order', () => {
    // map-export "Floating roots follow the primary tree".
    const map = mapOf([
      { id: 'p', text: '主题', children: [{ id: 'a', text: '甲', children: [] }] },
      {
        id: 'f1',
        text: '灵感',
        position: { x: -40, y: 120 },
        collapsed: true,
        note: '随手记',
        color: 'purple',
        children: [{ id: 'f1c', text: '- 待整理', children: [] }],
      },
      { id: 'f2', text: '待办', position: { x: 600, y: 0 }, children: [] },
    ]);

    const model = toReadModel(map);

    expect(model.map((root) => root.id)).toStrictEqual(['p', 'f1', 'f2']);
    expect(model).toStrictEqual([
      { id: 'p', title: '主题', children: [{ id: 'a', title: '甲', children: [] }] },
      {
        id: 'f1',
        title: '灵感',
        note: '随手记',
        color: 'purple',
        children: [{ id: 'f1c', title: '- 待整理', children: [] }],
      },
      { id: 'f2', title: '待办', children: [] },
    ]);
  });

  it('carries no collapsed and no position member on any node, floating roots included', () => {
    const map = mapOf([
      {
        id: 'p',
        text: '主题',
        collapsed: true,
        note: 'n',
        color: 'orange',
        children: [{ id: 'a', text: '甲', collapsed: false, children: [] }],
      },
      { id: 'f', text: '浮', position: { x: 1, y: 2 }, collapsed: true, children: [] },
    ]);

    expect(keysOf(toReadModel(map))).toStrictEqual([
      ['children', 'color', 'id', 'note', 'title'],
      ['children', 'id', 'title'],
      ['children', 'id', 'title'],
    ]);
  });

  it('passes an empty note and an empty title through verbatim', () => {
    // Dropping an empty note is the serialisers' rule ("Markdown output", "OPML output").
    const map = mapOf([{ id: 'r', text: '', note: '', children: [] }]);

    expect(toReadModel(map)).toStrictEqual([{ id: 'r', title: '', note: '', children: [] }]);
  });

  it('leaves the map it is given unchanged and shares no node with it', () => {
    const child: MindNode = { id: 'c', text: '甲', children: [] };
    const root: MindNode = { id: 'r', text: '想法', collapsed: true, children: [child] };
    const map = mapOf([root]);
    const before = structuredClone(map);

    const [converted] = toReadModel(map);

    expect(map).toStrictEqual(before);
    expect(converted).not.toBe(root);
    expect(converted?.children).not.toBe(root.children);
    expect(converted?.children[0]).not.toBe(child);
  });
});
