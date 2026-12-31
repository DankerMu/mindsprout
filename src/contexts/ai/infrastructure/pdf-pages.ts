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
  right: number;
  paragraph?: boolean;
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
      cell = { x: pos.x, y: pos.y, height, right: pos.right, text: word };
      cells.push(cell);
    } else {
      cell.text += ' ' + word;
      cell.right = Math.max(pos.right, cell.right);
    }
    edge = pos.right;
  }
  if (!cell) throw failure;
}

interface Grid {
  columns: Map<number, { index: number; edge: number }>;
  previous: number;
  confirmed: boolean;
}

function followsHeader(grid: Grid, first: Cell, count: number, next?: Cell) {
  // Separate distant regions. Two split phrases followed by a left-aligned
  // paragraph across a gap need another aligned line to establish a grid.
  const distance = (first.y - grid.previous) / first.height;
  if (distance > 4) return false;
  if (grid.confirmed || grid.columns.size > 2 || count > 1 || distance <= 2) return true;
  if (grid.columns.get(Math.round(first.x))?.index !== 0) return true;
  return next && next.y - first.y <= 4 * first.height && grid.columns.has(Math.round(next.x));
}

function align(row: Cell[], grid: Grid) {
  const fields = new Map<number, string>();
  for (const cell of row) {
    const column = grid.columns.get(Math.round(cell.x));
    // A line spanning the next column is prose, not a left-aligned table value.
    if (!column || cell.right > column.edge || fields.has(column.index)) return;
    fields.set(column.index, cell.text);
  }
  return fields;
}

function rowText(row: Cell[], grid: Grid, lines: Layout, next?: Cell) {
  const first = row[0];
  if (!first) throw failure;
  const fields = followsHeader(grid, first, row.length, next) ? align(row, grid) : undefined;
  grid.previous = first.y;
  grid.confirmed = !!fields;
  if (fields) {
    // Each absent field adds one separator beyond those already counted with words.
    lines.measure(grid.columns.size - row.length);
    return Array.from({ length: grid.columns.size }, (_, i) => fields.get(i) ?? '').join('\t');
  }
  grid.columns.clear();
  if (row.length > 1)
    row.forEach((cell, index) =>
      grid.columns.set(Math.round(cell.x), { index, edge: row[index + 1]?.x ?? Infinity }),
    );
  if (grid.columns.size !== row.length) grid.columns.clear();
  return row.map((cell) => cell.text).join('\t');
}

function emitRows(cells: Cell[], lines: Layout, rows: string[]) {
  cells.sort((a, b) => a.y - b.y);

  let columns = 0;
  const grid: Grid = { columns: new Map(), previous: 0, confirmed: false };
  let row: Cell[] = [];
  function flush(next?: Cell) {
    row.sort((a, b) => a.x - b.x);
    rows.push(rowText(row, grid, lines, next));
    if (row.length > 1 || grid.confirmed) columns++;
    row = [];
  }
  for (const cell of cells) {
    const first = row[0];
    // Allow baseline drift of up to half the smaller line height.
    if (first && cell.y - first.y > Math.min(cell.height, first.height) / 2) flush(cell);
    row.push(cell);
  }
  if (row.length) flush();
  return columns;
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
  const rows: string[] = [];
  let singles: Cell[] = [];
  let columns = 0;
  // Never merge independent paragraph blocks into rows across columns.
  for (const cell of cells) {
    if (!cell.paragraph) singles.push(cell);
    else {
      if (singles.length) {
        columns += emitRows(singles, lines, rows);
        singles = [];
      }
      rows.push(cell.text);
    }
  }
  if (singles.length) columns += emitRows(singles, lines, rows);
  uncertain ||= columns > 0;
  return { text: rows.join('\n'), table: columns > 1, uncertain };
}

function readFlow(lines: Layout, cells: Cell[]) {
  const start = cells.length;
  for (let block = lines.next(); block !== '</flow>'; block = lines.next()) {
    box(block, 'block');
    const first = cells.length;
    let count = 0;
    for (let line = lines.next(); line !== '</block>'; line = lines.next()) {
      box(line, 'line');
      readLine(lines, cells);
      count++;
    }
    if (first === cells.length) throw failure;
    if (count > 1 && cells.length - first === count) {
      for (const cell of cells.slice(first)) cell.paragraph = true;
    }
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
