import { imageBounds, LINE_HEIGHT, type ImageLayout, type Measure } from './image-geometry';
import type { ExportColor, ExportNode } from './read-model';
import { encodeXml } from './xml';

export interface ImagePalette {
  background: string;
  foreground: string;
  border: string;
  edge: string;
  nodes: Record<ExportColor, string>;
}

export const IMAGE_FONT_FAMILY =
  'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
export const IMAGE_FONT_SIZE = 14;

function paint(value: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Invalid export colour');
  return value;
}

export function toSvg(
  roots: readonly ExportNode[],
  layout: ImageLayout,
  measure: Measure,
  palette: ImagePalette,
): string {
  const { x, y, width, height } = imageBounds(layout.bounds);
  const w = String(width);
  const h = String(height);
  const edges: string[] = [];
  const nodes: string[] = [];
  const font = encodeXml(IMAGE_FONT_FAMILY, 'attribute');
  const text = `fill="${paint(palette.foreground)}" font-family="${font}" font-size="${String(IMAGE_FONT_SIZE)}" xml:space="preserve" dominant-baseline="central"`;
  function boxOf(node: ExportNode) {
    const position = layout.positions.get(node.id);
    const size = layout.sizes.get(node.id);
    if (!position || !size) throw new Error('Missing image geometry');
    const left = position.x - x;
    const top = position.y - y;
    const right = left + size.width;
    const middle = top + size.height / 2;
    if (
      ![size.width, size.height].every((side) => Number.isFinite(side) && side > 0) ||
      ![left, top, right, middle].every(Number.isFinite) ||
      size.height < size.lines.length * LINE_HEIGHT ||
      left < 0 ||
      top < 0 ||
      right > width ||
      top + size.height > height
    ) {
      throw new RangeError('Invalid image geometry');
    }
    return { left, top, right, middle, size };
  }
  type Box = ReturnType<typeof boxOf>;
  function edgePath(parent: Box, child: Box, id: string) {
    const side = layout.incoming.get(id);
    if (!side) throw new Error('Missing image geometry');
    if (side === 'bottom') {
      const sx = parent.left + parent.size.width / 2;
      const tx = child.left + child.size.width / 2;
      const sy = parent.top + parent.size.height;
      const my = sy / 2 + child.top / 2;
      return `M${[sx, sy].join(' ')} C${[sx, my, tx, my, tx, child.top].join(' ')}`;
    }
    const sx = parent[side];
    const tx = side === 'left' ? child.right : child.left;
    const mx = sx / 2 + tx / 2;
    return `M${[sx, parent.middle].join(' ')} C${[mx, parent.middle, mx, child.middle, tx, child.middle].join(' ')}`;
  }
  function visit(node: ExportNode, parent?: Box) {
    const box = boxOf(node);
    const { left, top, middle, size } = box;
    if (parent) {
      const d = edgePath(parent, box, node.id);
      edges.push(`<path d="${d}" stroke="${paint(palette.edge)}" fill="none"/>`);
    }
    const fill = node.color === undefined ? palette.background : palette.nodes[node.color];
    nodes.push(
      `<rect x="${String(left)}" y="${String(top)}" width="${String(size.width)}" height="${String(size.height)}" rx="6" fill="${paint(fill)}" stroke="${paint(palette.border)}"/>`,
    );
    // Use the exact lines from sizing, and centre each using the same font weight.
    const bold = parent === undefined;
    const spans = size.lines.map((line, index) => {
      const advance = measure(line, bold);
      if (!Number.isFinite(advance) || advance < 0 || advance > size.width)
        throw new RangeError('Invalid line width');
      const tx = left + (size.width - advance) / 2;
      const ty = middle + (index - (size.lines.length - 1) / 2) * LINE_HEIGHT;
      return `<tspan x="${String(tx)}" y="${String(ty)}">${encodeXml(line, 'text')}</tspan>`;
    });
    nodes.push(`<text ${text} font-weight="${bold ? '600' : '400'}">${spans.join('')}</text>`);
    for (const child of node.children) visit(child, box);
  }
  for (const root of roots) visit(root);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<rect width="${w}" height="${h}" fill="${paint(palette.background)}"/>`,
    ...edges,
    ...nodes,
    '</svg>',
    '',
  ].join('\n');
}
