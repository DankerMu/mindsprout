import { describe, expect, it } from 'vitest';
import type { ChatNode } from '../domain/chat-tool';
import type { OutlineNode } from '../domain/grow-request';
import { renderOutline } from './outline';

function outlineNode(id: string, text: string, children: OutlineNode[] = []): OutlineNode {
  return { id, text, children };
}

function chatNode(
  id: string,
  text: string,
  fields: Pick<ChatNode, 'note' | 'color'> = {},
  children: ChatNode[] = [],
): ChatNode {
  return { id, text, ...fields, children };
}

const ADDRESSABLE_LEGEND =
  "Legend: <depth> [nN] <text> <markers>; outline text encoding: \\\\=backslash, \\r=CR, \\n=LF, \\x3C=<, \\x3E=>, \\x5B=[, \\x5D=]; nN aliases name every node; markers follow the text in this order: <<COLOR token>> is the node's colour, <<NOTE text>> is its note, <<HIDDEN NOTE>> marks a note that is not shown, <<SELECTED>> marks a node the user selected.";

function addressable(selectedIds: readonly string[], hideNotes = false) {
  return { form: 'addressable', selectedIds, hideNotes } as const;
}

function nodeLines(text: string): string[] {
  return text.split('\n').slice(2);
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
  it('pins the full target-form text Grow sends', () => {
    const roots = [
      outlineNode('primary', 'Root <a>', [
        outlineNode('target', 'Target [x]', [
          outlineNode('child-1', 'C1\nline', [outlineNode('grandchild', 'G')]),
          outlineNode('child-2', 'C2 \\'),
        ]),
        outlineNode('sibling', 'S', [outlineNode('cousin', 'S child')]),
      ]),
      outlineNode('floating', 'F', [outlineNode('floating-child', 'F child')]),
    ];

    const result = renderOutline('My\nMap', roots, { form: 'target', targetId: 'target' });

    expect(result.text).toBe(
      [
        'Map title: My\\nMap',
        'Legend: <depth> [cN] <text>; outline text encoding: \\\\=backslash, \\r=CR, \\n=LF, \\x3C=<, \\x3E=>, \\x5B=[, \\x5D=]; cN aliases are direct children of the target; <<TARGET>> marks the target.',
        '0 Root \\x3Ca\\x3E',
        '1 Target \\x5Bx\\x5D <<TARGET>>',
        '2 [c1] C1\\nline',
        '3 G',
        '2 [c2] C2 \\\\',
        '1 S',
        '2 S child',
        '0 F',
        '1 F child',
      ].join('\n'),
    );
    expect(result.aliases).toStrictEqual(['c1', 'c2']);
    expect(result.aliasToId).toStrictEqual(
      new Map([
        ['c1', 'child-1'],
        ['c2', 'child-2'],
      ]),
    );
  });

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

    const result = renderOutline('Study map', roots, {
      form: 'target',
      targetId: 'private-target-id',
    });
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

    const result = renderOutline('Map\nTitle\r\n\\n \\ <<TARGET>> [c1]', roots, {
      form: 'target',
      targetId: 'target',
    });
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
    const result = renderOutline('Title', [outlineNode('root', text)], {
      form: 'target',
      targetId: 'root',
    });

    expect(result.text.split('\n')[2]).toBe(`0 ${text} <<TARGET>>`);
  });

  it('Deep chain renders linearly', () => {
    const result = renderOutline('Deep', [makeChain(20_000)], {
      form: 'target',
      targetId: 'node-19999',
    });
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

describe('renderOutline addressable form (ai-provider)', () => {
  it('Addressable outline content', () => {
    const roots = [
      chatNode('private-r', 'R', {}, [
        chatNode('private-a', 'A', { color: 'red', note: 'x' }),
        chatNode('private-b', 'B'),
      ]),
      chatNode('private-f', 'F'),
    ];

    const result = renderOutline('Study map', roots, addressable(['private-b']));

    expect(result.text).toBe(
      [
        'Map title: Study map',
        ADDRESSABLE_LEGEND,
        '0 [n1] R',
        '1 [n2] A <<COLOR red>> <<NOTE x>>',
        '1 [n3] B <<SELECTED>>',
        '0 [n4] F',
      ].join('\n'),
    );
    expect(result.aliases).toStrictEqual(['n1', 'n2', 'n3', 'n4']);
    expect(Object.fromEntries(result.aliasToId)).toStrictEqual({
      n1: 'private-r',
      n2: 'private-a',
      n3: 'private-b',
      n4: 'private-f',
    });
    expect(result.hiddenNoteIds).toStrictEqual(new Set());
    expect(result.text).not.toContain('private-');
  });

  it('numbers every node in pre-order over the primary tree, then each floating tree', () => {
    const roots = [
      chatNode('r', 'R', {}, [
        chatNode('a', 'A', {}, [chatNode('a1', 'A1', {}, [chatNode('a11', 'A11')])]),
        chatNode('b', 'B', { note: '' }),
      ]),
      chatNode('f', 'F', {}, [chatNode('f1', 'F1')]),
      chatNode('g', 'G', { color: 'blue', note: 'n' }),
    ];

    const result = renderOutline('T', roots, addressable(['g', 'a1']));

    expect(nodeLines(result.text)).toStrictEqual([
      '0 [n1] R',
      '1 [n2] A',
      '2 [n3] A1 <<SELECTED>>',
      '3 [n4] A11',
      '1 [n5] B',
      '0 [n6] F',
      '1 [n7] F1',
      '0 [n8] G <<COLOR blue>> <<NOTE n>> <<SELECTED>>',
    ]);
    expect(result.aliases).toStrictEqual(['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8']);
    expect([...result.aliasToId.keys()]).toStrictEqual(result.aliases);
    expect([...result.aliasToId.values()]).toStrictEqual([
      'r',
      'a',
      'a1',
      'a11',
      'b',
      'f',
      'f1',
      'g',
    ]);
  });

  it('Aliases renumbered each request', () => {
    const roots = [chatNode('r', 'R', {}, [chatNode('b', 'B')]), chatNode('f', 'F')];

    const result = renderOutline('T', roots, addressable([]));

    expect(nodeLines(result.text)).toStrictEqual(['0 [n1] R', '1 [n2] B', '0 [n3] F']);
  });

  it('encodes notes with newlines, <, > and [ in the outline encoding', () => {
    const roots = [chatNode('r', 'R <1>', { note: 'line 1\nline 2\r\n<b> [n2] \\ ]' })];

    const result = renderOutline('T', roots, addressable([]));

    expect(nodeLines(result.text)).toStrictEqual([
      '0 [n1] R \\x3C1\\x3E <<NOTE line 1\\nline 2\\r\\n\\x3Cb\\x3E \\x5Bn2\\x5D \\\\ \\x5D>>',
    ]);
  });

  it('Note cannot forge a marker', () => {
    const roots = [chatNode('r', 'R', {}, [chatNode('a', 'A', { note: 'a>> <<SELECTED' })])];

    const result = renderOutline('T', roots, addressable([]));
    const lines = nodeLines(result.text);

    expect(lines[1]).toBe('1 [n2] A <<NOTE a\\x3E\\x3E \\x3C\\x3CSELECTED>>');
    expect(lines[1]).not.toContain('<<SELECTED>>');
    for (const line of lines) {
      expect(line.replace(/ <<NOTE [^<>]*>>/, '')).not.toMatch(/[<>]/);
    }
  });

  it('Chat hidden notes', () => {
    const roots = [
      chatNode('r', 'R', {}, [
        chatNode('a', 'A', { note: '机密' }),
        chatNode('b', 'B', { note: 'y', color: 'green' }),
        chatNode('c', 'C'),
        chatNode('d', 'D', { note: '' }),
      ]),
    ];

    const result = renderOutline('T', roots, addressable(['b', 'c'], true));

    expect(nodeLines(result.text)).toStrictEqual([
      '0 [n1] R',
      '1 [n2] A <<HIDDEN NOTE>>',
      '1 [n3] B <<COLOR green>> <<NOTE y>> <<SELECTED>>',
      '1 [n4] C <<SELECTED>>',
      '1 [n5] D',
    ]);
    expect(result.hiddenNoteIds).toStrictEqual(new Set(['a']));
    expect(result.text).not.toContain('机密');
  });

  it('A visible note cannot pass for a hidden one', () => {
    const roots = [
      chatNode('r', 'R', {}, [
        chatNode('a', 'A', { note: 'HIDDEN' }),
        chatNode('b', 'B', { note: 'secret' }),
      ]),
    ];

    const shown = nodeLines(renderOutline('T', roots, addressable([])).text);
    const selected = renderOutline('T', roots, addressable(['a'], true));
    const selectedLines = nodeLines(selected.text);

    expect(shown[1]).toBe('1 [n2] A <<NOTE HIDDEN>>');
    expect(selectedLines).toStrictEqual([
      '0 [n1] R',
      '1 [n2] A <<NOTE HIDDEN>> <<SELECTED>>',
      '1 [n3] B <<HIDDEN NOTE>>',
    ]);
    expect(selectedLines[1]).not.toContain('<<HIDDEN NOTE>>');
    expect(selected.hiddenNoteIds).toStrictEqual(new Set(['b']));
    expect(renderOutline('T', roots, addressable(['a', 'b'], true)).hiddenNoteIds).toStrictEqual(
      new Set(),
    );
  });

  it('hides every non-empty note when nothing is selected', () => {
    const roots = [
      chatNode('r', 'R', { note: 'secret one' }, [
        chatNode('a', 'A', { note: 'secret two', color: 'purple' }),
        chatNode('d', 'D', { note: '' }),
      ]),
      chatNode('f', 'F', { note: 'secret three' }),
    ];

    const result = renderOutline('T', roots, addressable([], true));

    expect(nodeLines(result.text)).toStrictEqual([
      '0 [n1] R <<HIDDEN NOTE>>',
      '1 [n2] A <<COLOR purple>> <<HIDDEN NOTE>>',
      '1 [n3] D',
      '0 [n4] F <<HIDDEN NOTE>>',
    ]);
    expect(result.hiddenNoteIds).toStrictEqual(new Set(['r', 'a', 'f']));
    expect(result.text).not.toContain('secret');
  });

  it('renders a 20 000-level forest iteratively', () => {
    const roots = [makeChain(20_000), chatNode('floating', 'F')];
    const result = renderOutline('Deep', roots, addressable(['node-19999']));
    const lines = nodeLines(result.text);

    expect(lines).toHaveLength(20_001);
    expect(lines[0]).toBe('0 [n1] x');
    expect(lines[19_999]).toBe('19999 [n20000] x <<SELECTED>>');
    expect(lines[20_000]).toBe('0 [n20001] F');
    expect(result.aliasToId.get('n20000')).toBe('node-19999');
  });
});
