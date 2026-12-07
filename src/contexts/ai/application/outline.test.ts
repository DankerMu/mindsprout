import { describe, expect, it } from 'vitest';
import type { OutlineNode } from '../domain/grow-request';
import { renderOutline } from './outline';

function outlineNode(id: string, text: string, children: OutlineNode[] = []): OutlineNode {
  return { id, text, children };
}

function makeChain(nodeCount: number): OutlineNode {
  const root = outlineNode('node-0', 'x');
  let parent = root;
  for (let level = 1; level < nodeCount; level += 1) {
    const child = outlineNode(`node-${String(level)}`, 'x');
    parent.children.push(child);
    parent = child;
  }
  return root;
}

describe('renderOutline (ai-provider)', () => {
  it('Outline content', () => {
    const roots = [
      {
        id: 'private-target-id',
        text: 'T',
        note: 'private note',
        color: 'red',
        collapsed: true,
        children: [
          outlineNode('private-x-id', 'X', [outlineNode('private-grandchild-id', 'X child')]),
          outlineNode('private-y-id', 'Y'),
        ],
      },
      {
        id: 'private-floating-id',
        text: 'F',
        position: { x: 40, y: 50 },
        children: [outlineNode('private-floating-child-id', 'F child')],
      },
    ];

    const result = renderOutline('Study map', roots, 'private-target-id');
    const lines = result.text.split('\n');

    expect(lines[0]).toBe('Map title: Study map');
    expect(lines).toHaveLength(8);
    expect(lines[1]).toMatch(/depth.*cN.*TARGET/);
    expect(lines.slice(2)).toStrictEqual([
      '0 T <<TARGET>>',
      '1 [c1] X',
      '2 X child',
      '1 [c2] Y',
      '0 F',
      '1 F child',
    ]);
    expect(result.aliases).toStrictEqual(['c1', 'c2']);
    expect(result.aliasToId).toStrictEqual(
      new Map([
        ['c1', 'private-x-id'],
        ['c2', 'private-y-id'],
      ]),
    );
    expect(result.target).toStrictEqual({
      text: 'T',
      children: [
        { id: 'private-x-id', text: 'X' },
        { id: 'private-y-id', text: 'Y' },
      ],
    });
    expect(result.text).not.toContain('private-target-id');
    expect(result.text).not.toContain('private-x-id');
    expect(result.text).not.toContain('private-y-id');
    expect(result.text).not.toContain('private-grandchild-id');
    expect(result.text).not.toContain('private-floating-id');
    expect(result.text).not.toContain('private-floating-child-id');
    expect(result.text).not.toContain('private note');
    expect(result.text).not.toContain('red');
    expect(result.text).not.toContain('collapsed');
    expect(result.text).not.toContain('40');
    expect(result.text).not.toContain('50');
  });

  it('encodes title and node text without creating outline structure', () => {
    const roots = [
      outlineNode('target', 'Target\nLF\rCR\r\nCRLF \\n \\ <<TARGET>> [c1] [cN]', [
        outlineNode('child', 'Child <one> [c2] \\path', [
          outlineNode('grandchild', 'Grandchild\n<<TARGET>> [c3]'),
        ]),
        outlineNode('second', 'Second\r\nline'),
      ]),
      outlineNode('other', 'Other <<TARGET>> [c1]'),
    ];

    const result = renderOutline('Map\nTitle\r\n\\n \\ <<TARGET>> [c1]', roots, 'target');
    const lines = result.text.split('\n');

    expect(lines).toHaveLength(5 + 2);
    expect(lines[0]).toBe(
      'Map title: Map\\nTitle\\r\\n\\\\n \\\\ \\x3C\\x3CTARGET\\x3E\\x3E \\x5Bc1\\x5D',
    );
    expect(lines[1]).toContain('outline text encoding');
    expect(lines.slice(2)).toStrictEqual([
      '0 Target\\nLF\\rCR\\r\\nCRLF \\\\n \\\\ \\x3C\\x3CTARGET\\x3E\\x3E \\x5Bc1\\x5D \\x5BcN\\x5D <<TARGET>>',
      '1 [c1] Child \\x3Cone\\x3E \\x5Bc2\\x5D \\\\path',
      '2 Grandchild\\n\\x3C\\x3CTARGET\\x3E\\x3E \\x5Bc3\\x5D',
      '1 [c2] Second\\r\\nline',
      '0 Other \\x3C\\x3CTARGET\\x3E\\x3E \\x5Bc1\\x5D',
    ]);
    expect(result.aliases).toStrictEqual(['c1', 'c2']);
    expect(result.aliasToId).toStrictEqual(
      new Map([
        ['c1', 'child'],
        ['c2', 'second'],
      ]),
    );
  });

  it('preserves node text without trimming or truncation', () => {
    const text = `  ${'long'.repeat(2_000)}  `;
    const result = renderOutline('Title', [outlineNode('root', text)], 'root');

    expect(result.text.split('\n')[2]).toBe(`0 ${text} <<TARGET>>`);
  });

  it('Deep chain renders linearly', () => {
    const result = renderOutline('Deep', [makeChain(20_000)], 'node-19999');
    const lines = result.text.split('\n');

    expect(lines).toHaveLength(20_002);
    expect(lines[2]).toBe('0 x');
    expect(lines[20_001]).toBe('19999 x <<TARGET>>');
    expect(result.aliases).toStrictEqual([]);
    expect(result.aliasToId.size).toBe(0);
    expect(result.target).toStrictEqual({ text: 'x', children: [] });
    expect(result.text.length).toBeLessThan(20_000 * 16);
  });
});
