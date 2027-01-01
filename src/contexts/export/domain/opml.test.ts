import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toOpml } from './opml';
import readingPlan from './reading-plan.json';
import type { ExportNode } from './read-model';
import { toSvg } from './svg';

// Use an independent XML parser in the Node suite without loading a DOM or adding a package.
let venv: string;
beforeAll(() => {
  venv = mkdtempSync(join(tmpdir(), 'opml-'));
  execFileSync('python3', ['-m', 'venv', '--without-pip', venv]);
});
afterAll(() => {
  rmSync(venv, { recursive: true });
});

function parseXml(xml: string): unknown {
  const read = `
import json, sys, xml.etree.ElementTree as ET
doc = ET.fromstring(sys.stdin.buffer.read())
if doc.tag == "{http://www.w3.org/2000/svg}svg":
    print(json.dumps([n.text for n in doc.iter("{http://www.w3.org/2000/svg}tspan")]))
    sys.exit()
print(json.dumps({
    "title": doc.findtext("head/title"),
    "roots": [node.get("text") for node in doc.findall("body/outline")],
    "nodes": [node.attrib for node in doc.iter("outline")],
}))
`;
  return JSON.parse(
    execFileSync(join(venv, 'bin/python3'), ['-I', '-c', read], {
      input: xml,
      encoding: 'utf8',
    }),
  );
}

const leaf: ExportNode = { id: 'leaf', title: '甲', children: [] };
const title = '年度阅读';

it('round-trips the same title as an OPML attribute and SVG text through the XML parser', () => {
  const text = 'A & B <C>';
  const roots = [{ ...leaf, title: text }];
  const layout = {
    incoming: new Map(),
    positions: new Map([['leaf', { x: 0, y: 0 }]]),
    sizes: new Map([['leaf', { width: 114, height: 32, lines: [text] }]]),
    bounds: { minX: 0, minY: 0, maxX: 114, maxY: 32 },
  };
  const ink = '#111111';
  const svg = toSvg(roots, layout, () => 90, {
    background: '#ffffff',
    foreground: ink,
    border: ink,
    edge: ink,
    nodes: { red: ink, orange: ink, yellow: ink, green: ink, blue: ink, purple: ink },
  });
  expect(parseXml(toOpml(roots, title))).toMatchObject({ nodes: [{ text }] });
  expect(parseXml(svg)).toEqual([text]);
});

describe('toOpml: document and outlines', () => {
  it('writes the reading-plan map byte for byte', () => {
    const expected = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>年度阅读</title>
  </head>
  <body>
    <outline text="读书计划" _note="每月读两本。">
      <outline text="文学">
        <outline text="《活着》" _note="余华著。&#10;读后写一篇短评。"/>
      </outline>
      <outline text="1. 重读 *经典* &lt;草稿&gt; &amp; &quot;笔记&quot;"/>
    </outline>
    <outline text="灵感">
      <outline text="- 待整理"/>
    </outline>
  </body>
</opml>
`;
    expect(Buffer.from(toOpml(readingPlan, title))).toStrictEqual(Buffer.from(expected));
  });

  it('parses back to the map title, root order, node texts and notes', () => {
    const xml = toOpml(readingPlan, title);
    expect(xml.split('\n')[0]).toBe('<?xml version="1.0" encoding="UTF-8"?>');
    expect(parseXml(xml)).toStrictEqual({
      title: '年度阅读',
      roots: ['读书计划', '灵感'],
      nodes: [
        { text: '读书计划', _note: '每月读两本。' },
        { text: '文学' },
        { text: '《活着》', _note: '余华著。\n读后写一篇短评。' },
        { text: '1. 重读 *经典* <草稿> & "笔记"' },
        { text: '灵感' },
        { text: '- 待整理' },
      ],
    });
  });

  it('escapes the map title as element text', () => {
    expect(toOpml([leaf], '研发 & <测试> "一期"')).toContain(
      '<title>研发 &amp; &lt;测试&gt; &quot;一期&quot;</title>',
    );
  });

  it('writes a line break in a node title as a character reference', () => {
    expect(toOpml([{ ...leaf, title: '第一行\n第二行' }], title)).toContain(
      'text="第一行&#10;第二行"',
    );
  });

  it('writes a tab in a node title as a character reference', () => {
    expect(toOpml([{ ...leaf, title: '甲\t乙' }], title)).toContain('text="甲&#9;乙"');
  });

  it('normalizes CR LF and lone CR in a note', () => {
    const xml = toOpml([{ ...leaf, note: '第一行\r\n第二行\r第三行' }], title);
    expect(xml).toContain('_note="第一行&#10;第二行&#10;第三行"');
    expect(xml).not.toContain('\r');
  });

  it('omits an empty note', () => {
    expect(toOpml([{ ...leaf, note: '' }], title)).toContain('<outline text="甲"/>');
  });

  it('writes the parent before the self-closing leaf, then closes the parent', () => {
    const parent = {
      ...leaf,
      note: '备注',
      children: [{ id: 'child', title: '乙', children: [] }],
    };
    expect(toOpml([parent], title)).toContain(
      '    <outline text="甲" _note="备注">\n      <outline text="乙"/>\n    </outline>',
    );
  });

  it('drops forbidden characters and leaves well-formed XML', () => {
    const xml = toOpml([{ ...leaf, title: '甲\u0001乙\u000b丙' }], title);
    expect(xml).toContain('text="甲乙丙"');
    expect(parseXml(xml)).toMatchObject({ nodes: [{ text: '甲乙丙' }] });
  });

  it('includes only the title in the head, with no dates', () => {
    expect(toOpml([leaf], title)).toContain('<head>\n    <title>年度阅读</title>\n  </head>');
  });
});

describe('toOpml: text boundaries', () => {
  it('preserves literal entities, quotes, tabs and newlines as data in all three positions', () => {
    const input = ' &amp; "><outline/>\t甲\r\n乙\r丙';
    const text = ' &amp; "><outline/>\t甲\n乙\n丙';
    const xml = toOpml([{ ...leaf, title: input, note: input }], input);
    expect(xml).toContain('<title> &amp;amp; &quot;&gt;&lt;outline/&gt;\t甲\n乙\n丙</title>');
    expect(xml).toContain('_note=" &amp;amp; &quot;&gt;&lt;outline/&gt;&#9;甲&#10;乙&#10;丙"');
    expect(parseXml(xml)).toStrictEqual({
      title: text,
      roots: [text],
      nodes: [{ text, _note: text }],
    });
  });

  it('retains XML 1.0 boundary characters and non-BMP text while dropping lone surrogates', () => {
    const dirty = '\u0000 \u001f\ud7ff\ud800a\udfff\ue000\ufffd\ufffe\uffff𠀀🌱\u{10ffff}';
    const text = ' \ud7ffa\ue000\ufffd𠀀🌱\u{10ffff}';
    const xml = toOpml([{ ...leaf, title: dirty, note: dirty }], dirty);
    expect(parseXml(xml)).toStrictEqual({
      title: text,
      roots: [text],
      nodes: [{ text, _note: text }],
    });
  });

  it('keeps empty titles and omits a note with nothing left after XML filtering', () => {
    const xml = toOpml([{ ...leaf, title: '', note: '\u0000' }], '');
    expect(xml).toContain('<title></title>');
    expect(xml).toContain('<outline text=""/>');
  });

  it('keeps whitespace in a nonempty note', () => {
    expect(toOpml([{ ...leaf, note: ' \t\n' }], title)).toContain('_note=" &#9;&#10;"');
  });
});

describe('toOpml: tree order and file bytes', () => {
  it('includes all four descendants retained by the ACL for a collapsed node', () => {
    const books = {
      id: 'lit',
      title: '文学',
      children: [
        { id: 'one', title: '《活着》', children: [{ id: 'a', title: '短评', children: [] }] },
        { id: 'two', title: '《围城》', children: [{ id: 'b', title: '钱钟书', children: [] }] },
      ],
    };
    expect(parseXml(toOpml([{ ...leaf, children: [books] }], title))).toMatchObject({
      nodes: ['甲', '文学', '《活着》', '短评', '《围城》', '钱钟书'].map((text) => ({ text })),
    });
  });

  it('emits each floating root after the primary tree in roots order', () => {
    const roots = [
      { id: 'primary', title: '主题', children: [leaf] },
      { id: 'other', title: '灵感', children: [] },
      { id: 'last', title: '待办', children: [] },
    ];
    expect(parseXml(toOpml(roots, title))).toMatchObject({
      roots: ['主题', '灵感', '待办'],
      nodes: [{ text: '主题' }, { text: '甲' }, { text: '灵感' }, { text: '待办' }],
    });
  });

  it('leaves no trace of a colour', () => {
    expect(toOpml([{ ...leaf, color: 'red' }], title)).toBe(toOpml([leaf], title));
  });

  it('writes UTF-8 without a BOM or CR and ends in exactly one LF', () => {
    const text = toOpml(readingPlan, title);
    const bytes = Buffer.from(text);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toBe(text);
    expect(bytes.subarray(0, 3)).not.toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(bytes).not.toContain(13);
    expect(text).toMatch(/[^\n]\n$/);
  });

  it('is byte stable and does not mutate the input', () => {
    const before = structuredClone(readingPlan);
    const first = toOpml(readingPlan, title);
    expect(toOpml(readingPlan, title)).toBe(first);
    expect(readingPlan).toStrictEqual(before);
  });

  it('keeps an empty forest empty', () => {
    expect(parseXml(toOpml([], title))).toStrictEqual({ title, roots: [], nodes: [] });
  });
});
