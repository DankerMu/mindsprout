import { describe, expect, it } from 'vitest';
import { toMarkdown } from './markdown';
import type { ExportNode } from './read-model';

function node(title: string, children: ExportNode[] = [], note?: string): ExportNode {
  return { id: title, title, children, ...(note === undefined ? {} : { note }) };
}

const readingPlan = [
  node(
    '读书计划',
    [
      node('文学', [node('《活着》', [], '余华著。\n读后写一篇短评。')]),
      node('1. 重读 *经典* <草稿> & "笔记"'),
    ],
    '每月读两本。',
  ),
  node('灵感', [node('- 待整理')]),
];

describe('toMarkdown: tree order and file bytes', () => {
  it('writes the reading-plan map byte for byte, without a separate map title', () => {
    const expected = [
      '# 读书计划',
      '',
      '每月读两本。',
      '',
      '- 文学',
      '  - 《活着》',
      '',
      '    余华著。',
      '    读后写一篇短评。',
      '',
      '- 1\\. 重读 \\*经典\\* \\<草稿\\> \\& "笔记"',
      '',
      '# 灵感',
      '',
      '- \\- 待整理',
      '',
    ].join('\n');
    expect(new TextEncoder().encode(toMarkdown(readingPlan))).toStrictEqual(
      new TextEncoder().encode(expected),
    );
  });

  it('writes the four descendants of 文学 retained by the ACL for a collapsed subtree', () => {
    const books = node('文学', [
      node('《活着》', [node('短评')]),
      node('《围城》', [node('钱钟书')]),
    ]);
    expect(toMarkdown([node('读书计划', [books])])).toBe(
      '# 读书计划\n\n- 文学\n  - 《活着》\n    - 短评\n  - 《围城》\n    - 钱钟书\n',
    );
  });

  it('writes floating roots after the primary tree in roots order', () => {
    expect(toMarkdown([node('主题', [node('甲')]), node('灵感'), node('待办')])).toBe(
      '# 主题\n\n- 甲\n\n# 灵感\n\n# 待办\n',
    );
  });

  it('ignores node colours', () => {
    const child = node('甲');
    const roots = [node('主题', [child])];
    const plain = toMarkdown(roots);
    child.color = 'red';
    expect(toMarkdown(roots)).toBe(plain);
  });

  it('writes UTF-8 without BOM or CR and ends with exactly one LF', () => {
    const text = toMarkdown(readingPlan);
    const bytes = new TextEncoder().encode(text);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toBe(text);
    expect([...bytes.slice(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes).not.toContain(13);
    expect(bytes.at(-1)).toBe(10);
    expect(bytes.at(-2)).not.toBe(10);
  });

  it('is byte-stable and does not mutate the read model', () => {
    const before = structuredClone(readingPlan);
    const first = toMarkdown(readingPlan);
    expect(readingPlan).toStrictEqual(before);
    expect(toMarkdown(readingPlan)).toBe(first);
  });

  it('keeps all levels of a deep branch, including its final note', () => {
    let branch = node('末', [], '注');
    for (let i = 512; i > 0; i--) branch = node(String(i), [branch]);
    const text = toMarkdown([branch]);
    expect(text.split('\n')).toHaveLength(517);
    expect(text.endsWith(' '.repeat(1022) + '- 末\n\n' + ' '.repeat(1024) + '注\n')).toBe(true);
  });

  it('does not invent a heading for an empty forest', () => {
    expect(toMarkdown([])).toBe('');
  });
});

describe('toMarkdown: headings, items and notes', () => {
  it('writes a single root', () => {
    expect(toMarkdown([node('想法')])).toBe('# 想法\n');
  });

  it('separates a two-line root note from the heading and the list', () => {
    expect(toMarkdown([node('想法', [node('甲')], '第一行\n第二行')])).toBe(
      '# 想法\n\n第一行\n第二行\n\n- 甲\n',
    );
  });

  it('continues a noted item with its children before the next sibling', () => {
    const design = node('设计', [node('配色')], '先画草图。');
    expect(toMarkdown([node('项目', [design, node('开发')])])).toBe(
      '# 项目\n\n- 设计\n\n  先画草图。\n\n  - 配色\n- 开发\n',
    );
  });

  it('separates a last item note from a floating root by one blank line', () => {
    const project = node('项目', [node('设计', [], '先画草图。')]);
    expect(toMarkdown([project, node('灵感')])).toBe(
      '# 项目\n\n- 设计\n\n  先画草图。\n\n# 灵感\n',
    );
  });

  it('ends a last item note with just one LF', () => {
    expect(toMarkdown([node('项目', [node('设计', [], '先画草图。')])])).toBe(
      '# 项目\n\n- 设计\n\n  先画草图。\n',
    );
  });

  it('writes bare heading and list markers for empty titles', () => {
    expect(toMarkdown([node('', [node('', [node('甲')])])])).toBe('#\n\n-\n  - 甲\n');
  });

  it('writes no separator for empty notes on either root or item', () => {
    expect(toMarkdown([node('想法', [node('甲', [], '')], '')])).toBe('# 想法\n\n- 甲\n');
  });

  it('omits notes made entirely of blank lines, even between siblings', () => {
    const blank = '  \t\n\t ';
    expect(toMarkdown([node('想法', [node('甲', [], blank), node('乙')], blank)])).toBe(
      '# 想法\n\n- 甲\n- 乙\n',
    );
  });

  it('keeps a blank line in a root note', () => {
    expect(toMarkdown([node('想法', [], '第一段\n\n第二段')])).toBe('# 想法\n\n第一段\n\n第二段\n');
  });

  it('keeps an item note on both sides of an empty line in its content column', () => {
    const design = node('设计', [node('配色')], '第一段\n\n第二段');
    expect(toMarkdown([node('项目', [design])])).toBe(
      '# 项目\n\n- 设计\n\n  第一段\n\n  第二段\n\n  - 配色\n',
    );
  });

  it('merges adjacent blank lines at paragraph and file boundaries', () => {
    const design = node('设计', [], '\n甲\n \t\n\n乙\n\n');
    expect(toMarkdown([node('项目', [design], '\r\n根\r\n')])).toBe(
      '# 项目\n\n根\n\n- 设计\n\n  甲\n\n  乙\n',
    );
  });

  it('escapes a tilde fence before the list', () => {
    expect(toMarkdown([node('想法', [node('甲')], '~~~\n不是代码')])).toBe(
      '# 想法\n\n\\~\\~\\~\n不是代码\n\n- 甲\n',
    );
  });

  it('escapes an equals line under text', () => {
    expect(toMarkdown([node('想法', [], '不是标题\n===')])).toBe('# 想法\n\n不是标题\n\\=\\=\\=\n');
  });

  it.each([
    ['# 不是标题\n- 不是列表', '  \\# 不是标题\n  \\- 不是列表'],
    ['参考 https://a.com/?x=1', '  参考 https\\://a.com/?x\\=1'],
    ['a | b', '  a \\| b'],
    ['--- | ---', '  \\--- \\| ---'],
    ['a | b\n--- | ---', '  a \\| b\n  \\--- \\| ---'],
    ['第一段\n\n    缩进的一行', '  第一段\n\n  缩进的一行'],
    ['\t缩进的一行', '  缩进的一行'],
    ['第一行\r\n第二行\r第三行', '  第一行\n  第二行\n  第三行'],
  ])('writes an item note in its content column: %j', (note, expected) => {
    expect(toMarkdown([node('项目', [node('设计', [], note)])])).toBe(
      '# 项目\n\n- 设计\n\n' + expected + '\n',
    );
  });
});

describe('toMarkdown: escaping titles and note lines as text', () => {
  it.each([
    ['a*b_c', 'a\\*b\\_c'],
    ['[链接](x)', '\\[链接\\](x)'],
    ['<b>粗体</b>', '\\<b\\>粗体\\</b\\>'],
    ['# 标题', '\\# 标题'],
    ['`代码`', '\\`代码\\`'],
    ['C:\\目录', 'C\\:\\\\目录'],
    ['研发 & 测试', '研发 \\& 测试'],
    ['&lt;', '\\&lt;'],
    ['- 待办', '\\- 待办'],
    ['+1', '\\+1'],
    ['12) 步骤', '12\\) 步骤'],
    ['2026. 计划', '2026\\. 计划'],
    ['a - b', 'a - b'],
    ['v1.0', 'v1.0'],
    ['a + 12) b', 'a + 12) b'],
    ['~~删除~~', '\\~\\~删除\\~\\~'],
    ['==高亮==', '\\=\\=高亮\\=\\='],
    ['$5 到 $10', '\\$5 到 \\$10'],
    ['%%隐藏%%', '\\%\\%隐藏\\%\\%'],
    ['a | b', 'a \\| b'],
    ['见 ^abc', '见 \\^abc'],
    [
      'https://www.example.com/a_b?x=1&y=%20',
      'https\\://www\\.example.com/a\\_b?x\\=1\\&y\\=\\%20',
    ],
    ['见 (www.example.com)', '见 (www\\.example.com)'],
    ['WWW.EXAMPLE.COM', 'WWW\\.EXAMPLE.COM'],
    ['前WwW.a / www.b', '前WwW\\.a / www\\.b'],
    ['me@example.com', 'me@example.com'],
    ['a_b@example.com', 'a\\_b@example.com'],
    ['     x', 'x'],
    ['\ty', 'y'],
    ['  - z', '\\- z'],
    ['第一行\n第二行', '第一行 第二行'],
    ['一\r\n二\r三', '一 二 三'],
  ])('writes a title as text: %j', (title, expected) => {
    expect(toMarkdown([node(title, [node(title)])])).toBe(
      '# ' + expected + '\n\n- ' + expected + '\n',
    );
  });

  it('treats a title of spaces alone as empty', () => {
    expect(toMarkdown([node('   ', [node('\t  ')])])).toBe('#\n\n-\n');
  });

  it('applies the rule repeatedly, including to note lines after a tab', () => {
    const repeated = 'wWW.\\*'.repeat(1024);
    const expected = 'wWW\\.\\\\\\*'.repeat(1024);
    expect(toMarkdown([node(repeated, [], '\t' + repeated)])).toBe(
      '# ' + expected + '\n\n' + expected + '\n',
    );
  });
});
