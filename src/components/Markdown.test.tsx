import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Markdown } from './Markdown';

afterEach(cleanup);

const RAW_IMG = '<img src="https://example.test/x.png" onerror="alert(1)">';
const RAW_SCRIPT = '<script>alert(1)</script>';

function renderReply(text: string): HTMLElement {
  return render(<Markdown text={text} />).container;
}

function eventHandlerAttributes(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll('*')).flatMap((element) =>
    element.getAttributeNames().filter((name) => name.toLowerCase().startsWith('on')),
  );
}

it('renders headings, lists, emphasis and code as elements', () => {
  const root = renderReply(
    [
      '# 标题',
      '',
      '**要点** 和 *强调*，以及 `inline()`',
      '',
      '- 甲',
      '- 乙',
      '',
      '1. 一',
      '2. 二',
      '',
      '```',
      'const a = 1;',
      '```',
    ].join('\n'),
  );
  const view = within(root);
  expect(view.getByRole('heading', { level: 1 }).textContent).toBe('标题');
  expect(root.querySelector('strong')?.textContent).toBe('要点');
  expect(root.querySelector('em')?.textContent).toBe('强调');
  expect(root.querySelector('p > code')?.textContent).toBe('inline()');
  expect(root.querySelector('pre > code')?.textContent).toBe('const a = 1;\n');
  expect(Array.from(root.querySelectorAll('ul > li'), (li) => li.textContent)).toEqual([
    '甲',
    '乙',
  ]);
  expect(Array.from(root.querySelectorAll('ol > li'), (li) => li.textContent)).toEqual([
    '一',
    '二',
  ]);
});

it('shows block raw HTML as literal text and creates no element from it', () => {
  const root = renderReply(`${RAW_IMG}\n\n${RAW_SCRIPT}`);
  expect(root.textContent).toContain(RAW_IMG);
  expect(root.textContent).toContain(RAW_SCRIPT);
  expect(root.querySelector('img, script')).toBeNull();
  expect(eventHandlerAttributes(root)).toEqual([]);
});

it('shows inline raw HTML as literal text and creates no element from it', () => {
  const root = renderReply(`前文 ${RAW_IMG} 中间 ${RAW_SCRIPT} 后文`);
  expect(root.textContent).toBe(`前文 ${RAW_IMG} 中间 ${RAW_SCRIPT} 后文`);
  expect(root.querySelector('img, script')).toBeNull();
  expect(eventHandlerAttributes(root)).toEqual([]);
});

it('renders an image as its alt text only', () => {
  const root = renderReply('看 ![示意图](https://example.test/a.png) 这里');
  expect(root.textContent).toBe('看 示意图 这里');
  expect(root.querySelector('img')).toBeNull();
});

it('renders an image with an empty alt as nothing', () => {
  const root = renderReply('前![](https://example.test/a.png)后');
  expect(root.textContent).toBe('前后');
  expect(root.querySelector('img')).toBeNull();
});

it('renders a link as its text followed by its URL in plain text', () => {
  const root = renderReply('[文档](https://example.test/doc)');
  expect(root.textContent).toBe('文档 https://example.test/doc');
  expect(root.querySelector('a')).toBeNull();
});

it('renders reference-style links and images through the same rules', () => {
  const root = renderReply(
    [
      '[文档][d] 与 ![示意图][i]',
      '',
      '[d]: https://example.test/doc',
      '[i]: https://example.test/a.png',
    ].join('\n'),
  );
  expect(root.textContent).toBe('文档 https://example.test/doc 与 示意图');
  expect(root.querySelector('a, img')).toBeNull();
});

it('renders an autolink as its text followed by its URL', () => {
  const root = renderReply('<https://example.test/x>');
  expect(root.textContent).toBe('https://example.test/x https://example.test/x');
  expect(root.querySelector('a')).toBeNull();
});

it('drops an unsafe link URL and keeps only the link text', () => {
  const root = renderReply('[点我](javascript:alert(1))');
  expect(root.textContent).toBe('点我');
  expect(root.textContent).not.toContain('javascript:');
  expect(root.querySelector('a')).toBeNull();
});

it.each([
  ['[电话](tel:4001234567)', '电话 tel:4001234567'],
  ['[库](obsidian://open?vault=a)', '库 obsidian://open?vault=a'],
  ['[本地](localhost:3000/api)', '本地 localhost:3000/api'],
  ['[x](ftp://x.test/f)', 'x ftp://x.test/f'],
  ['[相对](/docs/a)', '相对 /docs/a'],
  ['[文件](javascript)', '文件 javascript'],
  ['[路径](/a/javascript:alert(1))', '路径 /a/javascript:alert(1)'],
  ['[查询](./a?t=1:2)', '查询 ./a?t=1:2'],
  ['[维基](https://zh.wikipedia.org/wiki/思维导图)', '维基 https://zh.wikipedia.org/wiki/思维导图'],
  [
    '[维基](https://zh.wikipedia.org/wiki/思维导图?q=a%20b)',
    '维基 https://zh.wikipedia.org/wiki/思维导图?q=a%20b',
  ],
  // ASCII escapes are the reply's own encoding and stay encoded.
  ['[x](https://e.test/100%25)', 'x https://e.test/100%25'],
  ['[x](https://e.test/a%2520b%20c)', 'x https://e.test/a%2520b%20c'],
  ['[x](https://e.test/a%0Ab)', 'x https://e.test/a%0Ab'],
  // A run that decodes to a control or format character (bidi override, C1) stays encoded.
  ['[x](https://e.test/a%E2%80%AEb)', 'x https://e.test/a%E2%80%AEb'],
  ['[x](https://e.test/a%C2%85b)', 'x https://e.test/a%C2%85b'],
  // The parser percent-encodes the stray `%` first, so the undecodable URL arrives as `%25A`.
  ['[坏](https://e.test/%E0%A4%A)', '坏 https://e.test/%E0%A4%25A'],
])('keeps a non-script link URL human-readable: %s', (input, expected) => {
  const root = renderReply(input);
  expect(root.textContent).toBe(expected);
  expect(root.querySelector('a')).toBeNull();
});

it.each([
  '[x](JAVASCRIPT:alert(1))',
  '[x](<java\tscript:alert(1)>)',
  '[x](java&#9;script:alert(1))',
  '[x](<\tjavascript:alert(1)>)',
  '[x](&#x20;javascript:alert(1))',
  // C0 and DEL controls that `\s` does not match reach the transform as %01 and %7F.
  '[x](<\u0001javascript:alert(1)>)',
  '[x](<java\u007fscript:alert(1)>)',
  '[x](vbscript:msgbox(1))',
  '[x](data:text/html,<script>alert(1)</script>)',
])('drops a script-capable link URL and keeps only the link text: %s', (input) => {
  const root = renderReply(input);
  expect(root.textContent).toBe('x');
  expect(root.querySelector('a')).toBeNull();
});

it('renders an image inside a link as alt text followed by the link URL', () => {
  const root = renderReply('[![图](https://example.test/a.png)](https://example.test/doc)');
  expect(root.textContent).toBe('图 https://example.test/doc');
  expect(root.querySelector('a, img')).toBeNull();
});

it('emits no element that can load a resource or navigate for any hostile input', () => {
  const root = renderReply(
    [
      RAW_IMG,
      '',
      RAW_SCRIPT,
      '',
      '<iframe src="https://example.test/frame"></iframe>',
      '',
      `前文 ${RAW_IMG} 后文 <a href="https://example.test/raw">raw</a>`,
      '',
      '![示意图](https://example.test/a.png) [文档](https://example.test/doc)',
      '',
      '<https://example.test/x> [点我](javascript:alert(1))',
      '',
      '[![图](https://example.test/a.png)](https://example.test/doc) [r][d] ![ri][d]',
      '',
      '[x](JAVASCRIPT:alert(1)) [x](vbscript:msgbox(1)) [x](<java\tscript:alert(1)>)',
      '',
      '[x](data:text/html,<script>alert(1)</script>) [电话](tel:4001234567)',
      '',
      '[库](obsidian://open?vault=a) [本地](localhost:3000/api) [坏](https://e.test/%E0%A4%A)',
      '',
      '[d]: https://example.test/doc',
    ].join('\n'),
  );
  expect(root.querySelectorAll('a, img, script, iframe, [src], [href]')).toHaveLength(0);
  expect(eventHandlerAttributes(root)).toEqual([]);
});
