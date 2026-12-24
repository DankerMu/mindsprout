import * as acl from '../../contexts/export/acl/map';
import {
  imageBounds,
  nodeSizes,
  pngSize,
  type Measure,
} from '../../contexts/export/domain/image-geometry';
import {
  IMAGE_FONT_FAMILY,
  IMAGE_FONT_SIZE,
  toSvg,
  type ImagePalette,
} from '../../contexts/export/domain/svg';
import type { MindMap } from '../../contexts/map/domain/types';

function exportPalette(): ImagePalette {
  const style = getComputedStyle(document.documentElement);
  // CSS minification can shorten a six-digit colour before it reaches the SVG writer.
  const read = (name: string) =>
    style
      .getPropertyValue('--export-' + name)
      .trim()
      .replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
  return {
    background: read('background'),
    foreground: read('foreground'),
    border: read('border'),
    edge: read('edge'),
    nodes: {
      red: read('node-red'),
      orange: read('node-orange'),
      yellow: read('node-yellow'),
      green: read('node-green'),
      blue: read('node-blue'),
      purple: read('node-purple'),
    },
  };
}

function canvasMeasure(): Measure {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Canvas 2D unavailable');
  const font = String(IMAGE_FONT_SIZE) + 'px ' + IMAGE_FONT_FAMILY;
  return (text, bold) => {
    context.font = bold ? '600 ' + font : font;
    return context.measureText(text).width;
  };
}

function composeImage(map: MindMap) {
  const measure = canvasMeasure();
  const tree = acl.toReadModel(map);
  const sizes = nodeSizes(tree, measure, {
    maxWidth: acl.NODE_MAX_WIDTH,
    padding: acl.ESTIMATE_PADDING,
    minWidth: acl.ESTIMATE_MIN_WIDTH,
    minHeight: acl.ESTIMATE_HEIGHT,
  });
  const layout = acl.expandedLayout(map, sizes);
  return { svg: toSvg(tree, layout, measure, exportPalette()), bounds: layout.bounds };
}

export function buildSvg(map: MindMap): string {
  return composeImage(map).svg;
}

export async function buildPng(map: MindMap): Promise<Blob> {
  const { svg, bounds } = composeImage(map);
  // naturalWidth and naturalHeight would round fractional layout coordinates before scaling.
  const { width, height } = imageBounds(bounds);
  const bitmap = pngSize(width, height);
  const image = new Image();
  // A blob: image emits a browser request. Decode the self-contained SVG inline.
  image.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D unavailable');
  context.drawImage(image, 0, 0, bitmap.width, bitmap.height);
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, 'image/png');
  });
  if (!blob?.size || blob.type !== 'image/png') throw new Error('No PNG bitmap');
  return blob;
}
