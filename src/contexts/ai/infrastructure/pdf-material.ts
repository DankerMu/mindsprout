import { crc32, inflateSync } from 'node:zlib';
import { parseMaterialInput } from '../application/material-input';
import {
  conversionErrors,
  convertDocument,
  maxImageBytes,
  type ConversionStep,
} from './conversion-supervisor';
import { readPdfPages } from './pdf-pages';

const { failure, overflow, blank } = conversionErrors;
type Page = Awaited<ReturnType<typeof readPdfPages>>[number];

function rasterPages(report: Buffer, count: number) {
  // A report that exceeds the supervisor's read budget means every page needs a render.
  if (!report.length) return;
  const [head, rule, ...rows] = report.toString().trimEnd().split('\n');
  if (!head?.startsWith('page   num  type ') || !/^-+$/u.test(String(rule))) throw failure;
  const pages = new Set<number>();
  for (const row of rows) {
    const page = Number(/^\s*(\d+)\s+\d+\s+\S+/u.exec(row)?.[1]);
    if (!Number.isInteger(page) || page < 1 || page > count) throw failure;
    pages.add(page);
  }
  return pages;
}

// Only omit a render on positive evidence from the pinned Cairo drawing stream.
// Glyph outlines in <defs> are not painted shapes. Never interpret or load SVG.
function needsDrawing(bytes: Buffer, text: string) {
  const svg = bytes.toString();
  const opening =
    /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" [^<>\n]+>\n/u.exec(
      svg,
    );
  if (!opening || !svg.endsWith('</svg>\n')) return true;
  const body = svg.slice(opening[0].length, -7);
  if (!text.trim()) return body !== '';
  if (!body.startsWith('<defs>\n')) return true;
  const paint = body.slice(body.indexOf('</defs>\n') + 8);
  return (
    !paint.includes('<use xlink:href="#glyph-') ||
    paint
      .trim()
      .split('\n')
      .some((row) => !/^<g [^>]+>$|^<\/g>$|^<use xlink:href="#glyph-\d+-\d+" [^>]+\/>$/u.test(row))
  );
}

// pdftoppm -png produces non-interlaced, 8-bit RGB. Check chunk boundaries
// and CRCs before inflating at most the exact scanline budget for this page.
function validateHeader(bytes: Buffer, kind: string, n: number) {
  if (kind !== 'IHDR' || n !== 13 || !bytes.subarray(24, 29).equals(Buffer.from([8, 2, 0, 0, 0])))
    throw failure;
}

function unpack(packed: Buffer, size: number) {
  // @types/node declares only Buffer for this overload even with info enabled.
  const output = inflateSync(packed, { maxOutputLength: size, info: true }) as unknown as {
    buffer: Buffer;
    engine: { bytesWritten: number };
  };
  if (output.engine.bytesWritten !== packed.length || output.buffer.length !== size) throw failure;
  return output.buffer;
}

function metadata(kind: string, n: number, used: number) {
  if (used || (kind !== 'tEXt' && !(kind === 'pHYs' && n === 9))) throw failure;
}

function scanlines(bytes: Buffer, size: number) {
  const packed = Buffer.alloc(bytes.length);
  let used = 0;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const n = bytes.readUInt32BE(offset);
    const end = offset + 8 + n;
    if (
      end + 4 > bytes.length ||
      crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)
    )
      throw failure;
    const kind = bytes.toString('latin1', offset + 4, offset + 8);
    if (offset === 8) validateHeader(bytes, kind, n);
    else if (kind === 'IDAT') used += bytes.copy(packed, used, offset + 8, end);
    else if (kind === 'IEND') {
      if (n !== 0 || end + 4 !== bytes.length) throw failure;
      return unpack(packed.subarray(0, used), size);
    } else metadata(kind, n, used);
    offset = end + 4;
  }
  throw failure;
}

function dimensions(bytes: Buffer, page: Page) {
  if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw failure;
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  const edge = 1600;
  const scale = edge / Math.max(page.width, page.height);
  // Poppler rounds the short dimension up to a whole pixel.
  if (
    !width ||
    !height ||
    Math.max(width, height) !== edge ||
    Math.abs(page.width * scale - width) > 1 ||
    Math.abs(page.height * scale - height) > 1
  )
    throw failure;
  const stride = 1 + 3 * width;
  const pixels = scanlines(bytes, stride * height);
  for (let row = 0; row < pixels.length; row += stride) if (Number(pixels[row]) > 4) throw failure;
  return { width, height };
}

async function needsRender(run: ConversionStep, rasters: Set<number> | undefined, p: Page) {
  return (
    !rasters ||
    p.table ||
    p.uncertain ||
    rasters.has(p.page) ||
    needsDrawing(await run(`marks:${String(p.page)}` as `marks:${number}`), p.text)
  );
}

async function collect(run: ConversionStep, signal: AbortSignal) {
  const pages = await readPdfPages(run, signal);
  const rasters = rasterPages(await run('images'), pages.length);
  const parts = [];
  let remaining = maxImageBytes;
  for (const p of pages) {
    if (p.text.trim())
      parts.push({
        kind: p.table ? 'table' : 'text',
        id: parts.length + 1,
        page: p.page,
        text: p.text,
      });
    if (await needsRender(run, rasters, p)) {
      const bytes = await run(p.page);
      remaining -= bytes.length;
      if (remaining < 0) throw overflow;
      parts.push({
        kind: 'image',
        id: parts.length + 1,
        page: p.page,
        mediaType: 'image/png',
        bytes,
        ...dimensions(bytes, p),
      });
    }
  }
  if (!parts.length) throw blank;
  const input = parseMaterialInput({ kind: 'whole', pages: pages.length, parts });
  if (input?.kind !== 'whole') throw failure;
  return input;
}

export async function readPdfMaterial(run: ConversionStep, signal: AbortSignal) {
  try {
    return await collect(async (task) => {
      signal.throwIfAborted();
      const bytes = await run(task);
      signal.throwIfAborted();
      return bytes;
    }, signal);
  } catch (error) {
    if (
      !signal.aborted &&
      (error === blank || error === overflow || error === conversionErrors.unsupported)
    )
      throw error;
    throw failure;
  }
}

// The launcher admits Word and writes its PDF in the same slot as extraction.
export function readPaginatedMaterial(
  source: Parameters<typeof convertDocument>[0],
  signal: AbortSignal,
  host?: Parameters<typeof convertDocument>[3],
) {
  return convertDocument(source, signal, readPdfMaterial, host);
}
