import type { ExportNode } from './read-model';

export interface ImageSize {
  width: number;
  height: number;
  // Keep the measured lines for the SVG writer, including the empty title's empty list.
  lines: readonly string[];
}

export interface ImageLayout {
  positions: ReadonlyMap<string, { x: number; y: number }>;
  // Parent side for each incoming edge, keyed by the child. Roots have none.
  incoming: ReadonlyMap<string, 'right' | 'left' | 'bottom'>;
  sizes: ReadonlyMap<string, ImageSize>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

interface Geometry {
  maxWidth: number;
  padding: number;
  minWidth: number;
  minHeight: number;
}

export type Measure = (text: string, bold: boolean) => number;

export const LINE_HEIGHT = 20;
const VERTICAL_PADDING = 12;
const MARGIN = 24;
const MAX_CANVAS_SIDE = 16_384;
const MAX_CANVAS_AREA = 16_777_216;

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

// D5: apply the desktop side limit and the mobile area limit on every device.
export function pngScale(width: number, height: number): number {
  if (!positive(width) || !positive(height)) throw new RangeError('Invalid SVG dimensions');
  // Two finite floating-root offsets can still overflow when multiplied.
  const area = width * height;
  const areaScale = Number.isFinite(area)
    ? Math.sqrt(MAX_CANVAS_AREA / area)
    : Math.sqrt(MAX_CANVAS_AREA) / Math.sqrt(width) / Math.sqrt(height);
  return Math.min(2, MAX_CANVAS_SIDE / width, MAX_CANVAS_SIDE / height, areaScale);
}

export function pngSize(width: number, height: number) {
  const scale = pngScale(width, height);
  const side = (length: number) => Math.max(1, Math.floor(length * scale));
  return { width: side(width), height: side(height) };
}

// Measure a candidate in full: kerning can change its width when a character is added.
export function wrapTitle(
  text: string,
  measure: Measure,
  maxWidth: number,
  bold = false,
): string[] {
  if (!positive(maxWidth)) throw new RangeError('Invalid title width');
  function fits(candidate: string) {
    const width = measure(candidate, bold);
    if (!Number.isFinite(width) || width < 0) throw new RangeError('Invalid text measurement');
    return width <= maxWidth;
  }
  const lines: string[] = [];
  function splitWord(word: string): string {
    let part = '';
    for (const char of word) {
      if (!fits(part + char)) {
        if (!fits(char)) throw new RangeError('Character exceeds title width');
        lines.push(part);
        part = '';
      }
      part += char;
    }
    return part;
  }
  let line = '';
  let spaces = '';
  for (const word of text.replace(/\r\n?|\n/g, ' ').split(/( +)/)) {
    if (word.startsWith(' ')) {
      spaces = word;
      continue;
    }
    const next = line + spaces + word;
    spaces = '';
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = fits(word) ? word : splitWord(word);
  }
  if (line) lines.push(line);
  return lines;
}

export function nodeSizes(
  roots: readonly ExportNode[],
  measure: Measure,
  { maxWidth, padding, minWidth, minHeight }: Geometry,
): Map<string, ImageSize> {
  const limit = maxWidth - padding;
  if (
    !positive(limit) ||
    padding < 0 ||
    !positive(minWidth) ||
    minWidth > maxWidth ||
    !positive(minHeight)
  ) {
    throw new RangeError('Invalid node geometry');
  }
  const sizes = new Map<string, ImageSize>();
  function visit(node: ExportNode, bold: boolean) {
    const lines = wrapTitle(node.title, measure, limit, bold);
    const widest = lines.reduce((width, line) => Math.max(width, measure(line, bold)), 0);
    sizes.set(node.id, {
      width: Math.max(minWidth, widest + padding),
      height: Math.max(minHeight, lines.length * LINE_HEIGHT + VERTICAL_PADDING),
      lines,
    });
    for (const child of node.children) visit(child, false);
  }
  for (const root of roots) visit(root, true);
  return sizes;
}

// The ACL supplies the union of all boxes from the same layout the canvas uses.
export function imageBounds({ minX, minY, maxX, maxY }: ImageLayout['bounds']) {
  const width = maxX - minX;
  const height = maxY - minY;
  if (!positive(width) || !positive(height)) throw new RangeError('Invalid layout bounds');
  return {
    x: minX - MARGIN,
    y: minY - MARGIN,
    width: width + 2 * MARGIN,
    height: height + 2 * MARGIN,
  };
}
