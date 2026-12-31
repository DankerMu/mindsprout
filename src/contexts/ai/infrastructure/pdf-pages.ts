import { setImmediate } from 'node:timers/promises';
import { conversionErrors, type ConversionStep } from './conversion-supervisor';

const { failure, overflow, unsupported } = conversionErrors;
const maxPages = 100;
const entities: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': "'",
  '&#39;': "'",
};

function pageCount(report: string) {
  const records = /^Pages: +(\d+)\nEncrypted: +(no|yes)\b/gmu;
  const record = records.exec(report);
  if (!record || records.test(report)) throw failure;
  if (record[2] === 'yes') throw unsupported;
  const count = Number(record[1]);
  if (count > maxPages) throw overflow;
  if (!count) throw failure;
  return count;
}

function pageRotations(info: Buffer) {
  const report = info.toString('utf8');
  const count = pageCount(report);
  const rotations: number[] = [];
  for (const [, page, angle] of report.matchAll(/^Page +(\d+) rot: +(\d+)$/gmu)) {
    if (
      rotations.length >= count ||
      Number(page) !== rotations.length + 1 ||
      ![0, 90, 180, 270].includes(Number(angle))
    )
      throw failure;
    rotations.push(Number(angle));
  }
  if (count !== rotations.length) throw failure;
  return rotations;
}

// The pinned pdftotext emits one element per line. Never parse the XHTML DTD,
// metadata or arbitrary XML. Require every closing tag even on a successful exit.
class Layout {
  private position: number;
  private remaining = 2 * 1024 * 1024;
  measure(bytes: number) {
    this.remaining -= bytes;
    if (this.remaining < 0) throw overflow;
  }
  private decoder = new TextDecoder('utf-8', { fatal: true });
  constructor(private xml: Buffer) {
    const opening = '\n</head>\n<body>\n<doc>\n';
    const index = xml.lastIndexOf(opening);
    if (index < 0) throw failure;
    this.position = index + opening.length;
  }
  next() {
    const end = this.xml.indexOf(10, this.position);
    if (end < 0) throw failure;
    const row = this.xml.subarray(this.position, end);
    this.position = end + 1;
    try {
      return this.decoder.decode(row).trim();
    } catch {
      // Invalid UTF-8 is not usable text.
      throw failure;
    }
  }
  finish(count: number) {
    if (
      count === maxPages &&
      this.xml
        .toString('utf8', this.position, this.position + 12)
        .trimStart()
        .startsWith('<page ')
    )
      throw overflow;
    if (!this.xml.subarray(this.position).equals(Buffer.from('</doc>\n</body>\n</html>\n')))
      throw failure;
  }
}

function box(line: string, kind: string) {
  const match =
    /^<(block|line|word) xMin="(-?\d+(?:\.\d+)?)" yMin="(-?\d+(?:\.\d+)?)" xMax="(-?\d+(?:\.\d+)?)" yMax="(-?\d+(?:\.\d+)?)">/u.exec(
      line,
    );
  if (match?.[1] !== kind || (kind !== 'word' && match[0] !== line)) throw failure;
  const x = Number(match[2]),
    y = Number(match[3]),
    right = Number(match[4]),
    bottom = Number(match[5]);
  if (!Number.isFinite(x + y + right + bottom) || right < x || bottom < y) throw failure;
  return { x, y, right, bottom };
}

interface Cell {
  x: number;
  y: number;
  height: number;
  text: string;
}

function readLine(lines: Layout, cells: Cell[]) {
  let cell: Cell | undefined;
  let edge = 0;
  for (let line = lines.next(); line !== '</line>'; line = lines.next()) {
    const pos = box(line, 'word');
    if (!line.endsWith('</word>')) throw failure;
    const literal = line.slice(line.indexOf('>') + 1, -7);
    if (!literal || /[<\0]|&(?!(?:lt|gt|amp|quot|apos|#39);)/u.test(literal)) throw failure;
    const word = literal.replace(/&(?:lt|gt|amp|quot|apos|#39);/gu, (key) => entities[key] ?? key);
    // A space, tab or newline separates words. No separator between pages.
    lines.measure(Buffer.byteLength(word) + Number(cells.length > 0));
    const height = pos.bottom - pos.y;
    // A large horizontal gap within one Poppler line can still be a cell boundary.
    if (!cell || pos.x - edge > Math.max(height, cell.height)) {
      cell = { x: pos.x, y: pos.y, height, text: word };
      cells.push(cell);
    } else cell.text += ' ' + word;
    edge = pos.right;
  }
  if (!cell) throw failure;
}

function rowText(row: Cell[], header: Map<number, number>, lines: Layout) {
  // Insert empty cells only where both adjacent columns line up with the header.
  const fields: string[] = [];
  let previous: number | undefined;
  for (const cell of row) {
    const column = header.get(Math.round(cell.x));
    if (previous !== undefined && column !== undefined && column > previous + 1) {
      const gap = column - previous - 1;
      lines.measure(gap);
      fields.push('\t'.repeat(gap) + cell.text);
    } else fields.push(cell.text);
    previous = column;
  }
  return fields.join('\t');
}

function arrange(cells: Cell[], lines: Layout) {
  let uncertain = cells.some((cell, i) => {
    const prior = cells[i - 1];
    // Distinct, staggered columns need the render as well as the text.
    return (
      prior &&
      (cell.y < prior.y || Math.abs(cell.x - prior.x) > Math.max(cell.height, prior.height) * 3)
    );
  });
  cells.sort((a, b) => a.y - b.y);
  const rows: string[] = [];
  let columns = 0;
  const header = new Map<number, number>();
  let row: Cell[] = [];
  function flush() {
    row.sort((a, b) => a.x - b.x);
    rows.push(rowText(row, header, lines));
    if (row.length === 1) header.clear();
    else {
      columns++;
      if (!header.size) row.forEach((cell, i) => header.set(Math.round(cell.x), i));
    }
    row = [];
  }
  for (const cell of cells) {
    const first = row[0];
    // Allow baseline drift of up to half the smaller line height.
    if (first && cell.y - first.y > Math.min(cell.height, first.height) / 2) flush();
    row.push(cell);
  }
  if (row.length) flush();
  uncertain ||= columns > 0;
  return { text: rows.join('\n'), table: columns > 1, uncertain };
}

function readFlow(lines: Layout, cells: Cell[]) {
  const start = cells.length;
  for (let block = lines.next(); block !== '</flow>'; block = lines.next()) {
    box(block, 'block');
    const first = cells.length;
    for (let line = lines.next(); line !== '</block>'; line = lines.next()) {
      box(line, 'line');
      readLine(lines, cells);
    }
    if (first === cells.length) throw failure;
  }
  if (start === cells.length) throw failure;
}

function readPage(lines: Layout, rotation: number) {
  const [, w, h] =
    /^<page width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)">$/u.exec(lines.next()) ?? [];
  // Word boxes are already rotated by Poppler. Only the media box is unrotated.
  const [width, height] = rotation % 180 === 0 ? [Number(w), Number(h)] : [Number(h), Number(w)];
  if (!Number.isFinite(width + height) || width <= 0 || height <= 0) throw failure;
  const cells: Cell[] = [];
  for (let flow = lines.next(); flow !== '</page>'; flow = lines.next()) {
    if (flow !== '<flow>') throw failure;
    readFlow(lines, cells);
  }
  return { width, height, rotation, ...arrange(cells, lines) };
}

function active(signal: AbortSignal) {
  if (signal.aborted) throw failure;
}

export async function readPdfPages(run: ConversionStep, signal: AbortSignal) {
  active(signal);
  const rotations = pageRotations(await run('info'));
  active(signal);
  const lines = new Layout(await run('text'));
  const pages = [];
  for (const rotation of rotations) {
    // Service the supervisor's deadline and disconnect before consuming another page.
    await setImmediate();
    active(signal);
    pages.push({ page: pages.length + 1, ...readPage(lines, rotation) });
  }
  lines.finish(pages.length);
  return pages;
}
