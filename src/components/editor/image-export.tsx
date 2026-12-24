import * as acl from '../../contexts/export/acl/map';
import { nodeSizes, type Measure } from '../../contexts/export/domain/image-geometry';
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

export function buildSvg(map: MindMap): string {
  const measure = canvasMeasure();
  const tree = acl.toReadModel(map);
  const sizes = nodeSizes(tree, measure, {
    maxWidth: acl.NODE_MAX_WIDTH,
    padding: acl.ESTIMATE_PADDING,
    minWidth: acl.ESTIMATE_MIN_WIDTH,
    minHeight: acl.ESTIMATE_HEIGHT,
  });
  const layout = acl.expandedLayout(map, sizes);
  return toSvg(tree, layout, measure, exportPalette());
}
