import type { ExportNode } from './read-model';
import { encodeXml } from './xml';

export function toOpml(roots: readonly ExportNode[], title: string): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${encodeXml(title, 'text')}</title>`,
    '  </head>',
    '  <body>',
  ];

  // A null after the children closes their parent without recursing into deep trees.
  const pending: (ExportNode | null)[] = [...roots].reverse();
  let depth = 2;
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node === null) {
      depth--;
      lines.push('  '.repeat(depth) + '</outline>');
      continue;
    }
    const note = encodeXml(node.note ?? '', 'attribute');
    const text = encodeXml(node.title, 'attribute');
    const outline = `${'  '.repeat(depth)}<outline text="${text}"${note ? ` _note="${note}"` : ''}`;
    if (node.children.length === 0) {
      lines.push(outline + '/>');
    } else {
      lines.push(outline + '>');
      depth++;
      pending.push(null);
      for (const child of [...node.children].reverse()) pending.push(child);
    }
  }
  lines.push('  </body>', '</opml>', '');
  return lines.join('\n');
}
