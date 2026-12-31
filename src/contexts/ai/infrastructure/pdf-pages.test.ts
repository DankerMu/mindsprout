import { expect, it, vi } from 'vitest';
import { readPdfPages } from './pdf-pages';

const signal = new AbortController().signal;
const report = (count: number, rotation = 0) => `Pages:           ${String(count)}
Encrypted:       no
${Array.from({ length: count }, (_, i) => 'Page    ' + String(i + 1) + ' rot:   ' + String(rotation)).join('\n')}
PDF version:     1.3
`;
const page = (lines = '') =>
  '<page width="595.275600" height="841.889800">\n' + lines + '</page>\n';
const documentText = (pages: string) =>
  Buffer.from(
    '<html>\n<head>\n<title>private</title>\n</head>\n<body>\n<doc>\n' +
      pages +
      '</doc>\n</body>\n</html>\n',
  );
const tool = (info: string, text: Buffer) =>
  vi.fn((task: string | number) => Promise.resolve(task === 'info' ? Buffer.from(info) : text));

// Reading-oriented boxes from the bilingual frozen corpus, tests/support/intake/18–19.pdf.
function line(x: number, y: number, words: string[]) {
  const box = (left: number) =>
    `xMin="${String(left)}" yMin="${String(y)}" xMax="${String(left + 30)}" yMax="${String(y + 14)}"`;
  const body = words
    .map((word, i) => `          <word ${box(x + 34 * i)}>${word}</word>\n`)
    .join('');
  return `    <flow>\n      <block ${box(x)}>\n        <line ${box(x)}>\n${body}        </line>\n      </block>\n    </flow>\n`;
}

it('retains physical positions including pages without text and decodes only emitted words', async () => {
  const run = tool(
    report(3),
    documentText(
      page(line(64, 96, ['观测开始：北区温室'])) +
        page() +
        page(line(64, 96, ['Survey', 'opens:', 'North', '&amp;', 'West'])),
    ),
  );
  const result = await readPdfPages(run, signal);
  expect(result.map((p) => [p.page, p.text, p.table, p.uncertain])).toEqual([
    [1, '观测开始：北区温室', false, false],
    [2, '', false, false],
    [3, 'Survey opens: North & West', false, false],
  ]);
  expect(run.mock.calls).toEqual([['info'], ['text']]);
  await expect(readPdfPages(run, signal)).resolves.toStrictEqual(result);
});

it.each([
  ['测区', '苗株数', '东床', '西床', '观测结束：记录完整'],
  ['Bed', 'Seedlings', 'East', 'West', 'Survey closed: record complete'],
] as const)(
  'restores the %s table by aligned rows even when extracted column first',
  async (a, b, c, d, e) => {
    const body =
      line(80, 126, [a]) +
      line(80, 169, [c]) +
      line(80, 212, [d]) +
      line(292, 126, [b]) +
      line(292, 169, ['17']) +
      line(292, 212, ['23']) +
      line(68, 445, e.split(' '));
    const run = tool(report(1), documentText(page(body)));
    await expect(readPdfPages(run, signal)).resolves.toMatchObject([
      { page: 1, text: `${a}\t${b}\n${c}\t17\n${d}\t23\n${e}`, table: true, uncertain: true },
    ]);
  },
);

it('keeps rectangular page orientation and marks competing columns and overlapping text', async () => {
  const body =
    line(300, 22, ['right']) +
    line(15, 20, ['left']) +
    line(20, 98, ['more']) +
    line(22, 98, ['extra']);
  const run = tool(report(1, 90), documentText(page(body)));
  await expect(readPdfPages(run, signal)).resolves.toMatchObject([
    {
      width: 841.8898,
      height: 595.2756,
      rotation: 90,
      text: 'left\tright\nmore\textra',
      uncertain: true,
    },
  ]);
});

it('preserves line boundaries and decodes escaped markup once without interpreting links', async () => {
  const body =
    line(15, 22, ['&lt;A&gt;', '&quot;B&quot;', '&apos;C&#39;']) + line(15, 48, ['&amp;lt;']);
  await expect(
    readPdfPages(tool(report(1), documentText(page(body))), signal),
  ).resolves.toMatchObject([{ text: '<A> "B" \'C\'\n&lt;', uncertain: false }]);
});

const failed = { status: 422, code: 'conversion-failed', message: 'conversion-failed' };
const overflow = { status: 413, code: 'material-too-large' };
const sample = page(line(10, 50, ['marker']));
it.each([
  [
    report(1).replace('no', 'yes (print:yes copy:no)'),
    { status: 422, code: 'unsupported-material' },
  ],
  [report(0), failed],
  [report(101), overflow],
  ['Pages:           1\n', failed],
  ['Pages: 1\nEncrypted: no\n' + report(1), failed],
  [report(1, 45), failed],
  [report(2).replace('2 rot', '1 rot'), failed],
] as const)('refuses protected or invalid info %# before requesting text', async (info, error) => {
  const run = tool(info, documentText(sample));
  await expect(readPdfPages(run, signal)).rejects.toMatchObject(error);
  expect(run).toHaveBeenCalledOnce();
});

it.each([
  documentText(sample),
  documentText(sample.repeat(3)),
  documentText(sample + sample.replace('</line>', '')),
  documentText(sample + sample.replace('</flow>', '')),
  documentText(sample + sample.replace('</page>', '')),
  documentText(sample + sample.replace('xMin="10"', 'xMin="NaN"')),
  documentText(sample + page().replace('595.275600', '0')),
  documentText(sample + sample.replace('marker', 'marker &other;')),
  documentText(sample.repeat(2)).subarray(0, -11),
  Buffer.from('<doc>\n' + sample.repeat(2) + '</doc>\n'),
  Buffer.concat([documentText(sample).subarray(0, -23), Buffer.from([0xff, 10])]),
])('discards all earlier text on nominally successful but damaged layout %#', async (body) => {
  await expect(readPdfPages(tool(report(2), body), signal)).rejects.toMatchObject(failed);
});

it('does not start text extraction after cancellation during the page report', async () => {
  const controller = new AbortController();
  const run = vi.fn(() => {
    controller.abort('private');
    return Promise.resolve(Buffer.from(report(1)));
  });
  await expect(readPdfPages(run, controller.signal)).rejects.toMatchObject(failed);
  expect(run).toHaveBeenCalledOnce();
});

it('accepts 100 complete physical pages including 99 blanks', async () => {
  const pages = await readPdfPages(
    tool(report(100), documentText(page().repeat(99) + sample)),
    signal,
  );
  expect(pages).toHaveLength(100);
  expect(pages.at(-1)).toMatchObject({ page: 100, text: 'marker' });
});

it('counts UTF-8 across pages and includes every emitted row, space and cell separator', async () => {
  const start = page(line(1, 10, ['a', 'b']) + line(300, 10, ['c']) + line(1, 44, ['d']));
  const exact = '🌲'.repeat(524286) + 'e';
  const run = (suffix: string) =>
    readPdfPages(
      tool(report(2), documentText(start + page(line(5, 12, [exact + suffix])))),
      signal,
    );
  const result = await run('');
  expect(result.map((p) => p.text)).toEqual(['a b\tc\nd', exact]);
  await expect(run('x').then(() => false)).rejects.toMatchObject(overflow);
});

it('stops on the first byte of overflow before parsing later invalid content', async () => {
  const body = page(line(1, 1, ['é'.repeat(1048576), 'x'])) + 'corrupted final page';
  await expect(readPdfPages(tool(report(2), documentText(body)), signal)).rejects.toMatchObject(
    overflow,
  );
});

it.each([
  sample.replace('<flow>', '<flow>\n</flow>\n<flow>'),
  sample.replace('        <line', '      </block>\n        <line'),
  sample.replace('marker</word>', 'marker'),
  sample.replace('xMax="40"', 'xMax="1"'),
  sample.replace(/ *<word.*\n/u, ''),
  sample.replace('<line ', '<line bad="1" '),
  sample.replace('yMax="64">\n        <line', 'yMax="64">missing\n        <line'),
])('never treats a damaged text flow as a blank area %#', async (layout) => {
  await expect(readPdfPages(tool(report(1), documentText(layout)), signal)).rejects.toMatchObject(
    failed,
  );
});

it('rejects a short final tag with no terminator and no final document', async () => {
  const bytes = documentText(sample);
  await expect(
    readPdfPages(tool(report(1), bytes.subarray(0, bytes.indexOf('</page>') + 3)), signal),
  ).rejects.toMatchObject(failed);
});

it('checks cancellation before the first command and after the last command', async () => {
  const controller = new AbortController();
  const run = tool(report(1), documentText(sample));
  await expect(readPdfPages(run, AbortSignal.abort('private'))).rejects.toMatchObject(failed);
  expect(run).not.toHaveBeenCalled();
  await expect(
    readPdfPages(async (task) => {
      const result = await run(task);
      if (task === 'text') controller.abort('private');
      return result;
    }, controller.signal),
  ).rejects.toMatchObject(failed);
});

it('marks staggered columns as uncertain and separates horizontal cell gaps within a line', async () => {
  const columns = line(20, 15, ['first']) + line(320, 30, ['second']);
  const grouped = line(20, 60, ['left', 'right'])
    .replace('xMin="54"', 'xMin="300"')
    .replace('xMax="84"', 'xMax="330"');
  const run = tool(report(2), documentText(page(columns) + page(grouped)));
  await expect(readPdfPages(run, signal)).resolves.toMatchObject([
    { text: 'first\nsecond', uncertain: true },
    { text: 'left\tright', uncertain: true },
  ]);
});

it('preserves a recoverable empty table cell under its header', async () => {
  const body =
    line(20, 10, ['Bed']) +
    line(100, 10, ['Owner']) +
    line(200, 10, ['Count']) +
    line(20, 50, ['West']) +
    line(200, 50, ['23']);
  await expect(
    readPdfPages(tool(report(1), documentText(page(body))), signal),
  ).resolves.toMatchObject([
    { text: 'Bed\tOwner\tCount\nWest\t\t23', table: true, uncertain: true },
  ]);
});

it('refuses non-finite word and page bounds', async () => {
  const huge = '8'.repeat(400);
  await expect(
    readPdfPages(
      tool(report(1), documentText(sample.replace('xMax="40"', 'xMax="' + huge + '"'))),
      signal,
    ),
  ).rejects.toMatchObject(failed);
  await expect(
    readPdfPages(tool(report(1), documentText(sample.replace('595.275600', huge))), signal),
  ).rejects.toMatchObject(failed);
});

it('treats a 101st physical page in the layout as overflow even on a short report', async () => {
  await expect(
    readPdfPages(tool(report(100), documentText(page().repeat(101))), signal),
  ).rejects.toMatchObject(overflow);
});

const heading = line(20, 10, ['Bed']) + line(100, 10, ['Owner']) + line(200, 10, ['Count']);

it('keeps empty columns and repeated single-value rows aligned under the same header', async () => {
  const body =
    heading +
    line(100, 40, ['林']) +
    line(200, 40, ['23']) +
    line(200, 70, ['17']) +
    line(100, 100, ['Lee']) +
    line(20, 130, ['West']) +
    line(20, 160, ['East']) +
    line(100, 160, ['Ash']) +
    line(20, 190, ['North']) +
    line(200, 190, ['8']);
  await expect(
    readPdfPages(tool(report(1), documentText(page(body))), signal),
  ).resolves.toMatchObject([
    {
      text: 'Bed\tOwner\tCount\n\t林\t23\n\t\t17\n\tLee\t\nWest\t\t\nEast\tAsh\t\nNorth\t\t8',
      table: true,
      uncertain: true,
    },
  ]);
});

it('distinguishes adjacent prose and a new table from sparse data', async () => {
  const body =
    heading +
    line(200, 30, ['17']) +
    line(20, 50, ['Summary', 'of', 'these', 'figures']) +
    line(100, 70, ['Next']) +
    line(20, 90, ['A']) +
    line(300, 90, ['B']) +
    line(300, 110, ['4']) +
    line(20, 230, ['End']);
  await expect(
    readPdfPages(tool(report(1), documentText(page(body))), signal),
  ).resolves.toMatchObject([
    {
      text: 'Bed\tOwner\tCount\n\t\t17\nSummary of these figures\nNext\nA\tB\n\t4\nEnd',
      table: true,
      uncertain: true,
    },
  ]);
});

it('includes leading, interior and trailing empty cells in the exact 2 MiB budget', async () => {
  const body = heading + line(100, 40, ['林']) + line(20, 70, ['West']) + line(200, 70, ['23']);
  const expected = 'Bed\tOwner\tCount\n\t林\t\nWest\t\t23';
  const remaining = 'x'.repeat(2097152 - Buffer.byteLength(expected));
  const run = (extra: string) =>
    readPdfPages(
      tool(report(2), documentText(page(body) + page(line(10, 10, [remaining + extra])))),
      signal,
    );
  expect((await run(''))[0]?.text).toBe(expected);
  await expect(run('x').then(() => false)).rejects.toMatchObject(overflow);
});

// The two lines belong to the same Poppler block, unlike the single-line table cells.
function paragraph(x: number, y: number, label: string) {
  const first = line(x, y, [label + '1']);
  const second = line(x, y + 18, [label + '2']);
  return (
    first.slice(0, first.indexOf('      </block>')) + second.slice(second.indexOf('        <line'))
  );
}

it('reads each independent multiline block to its end on aligned column baselines', async () => {
  const columns = paragraph(20, 10, 'A') + paragraph(300, 10, 'B');
  const sameFlow = columns.replace('    </flow>\n    <flow>\n', '');
  await expect(
    readPdfPages(tool(report(2), documentText(page(columns) + page(sameFlow))), signal),
  ).resolves.toMatchObject([
    { text: 'A1\nA2\nB1\nB2', table: false, uncertain: true },
    { text: 'A1\nA2\nB1\nB2', table: false, uncertain: true },
  ]);
});

it('keeps paragraph order around column-first table cells on the same page', async () => {
  const body =
    paragraph(20, 10, 'A') +
    paragraph(300, 10, 'B') +
    line(20, 90, ['Bed']) +
    line(20, 110, ['West']) +
    line(300, 90, ['Count']) +
    line(300, 110, ['23']) +
    paragraph(20, 130, 'End');
  await expect(
    readPdfPages(tool(report(1), documentText(page(body))), signal),
  ).resolves.toMatchObject([
    {
      text: 'A1\nA2\nB1\nB2\nBed\tCount\nWest\t23\nEnd1\nEnd2',
      table: true,
      uncertain: true,
    },
  ]);
});

it('retains a left-only first data row before the next aligned sparse row', async () => {
  const pair =
    line(20, 10, ['Item']) +
    line(200, 10, ['Count']) +
    line(20, 50, ['North']) +
    line(200, 90, ['8']);
  const triple = heading + line(20, 50, ['East']);
  await expect(
    readPdfPages(tool(report(2), documentText(page(pair) + page(triple))), signal),
  ).resolves.toMatchObject([
    { text: 'Item\tCount\nNorth\t\n\t8', table: true },
    { text: 'Bed\tOwner\tCount\nEast\t\t', table: true },
  ]);
});
