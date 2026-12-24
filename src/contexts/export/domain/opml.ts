import type { ExportNode } from './read-model';

// XML 1.0 Char, after normalizing CR LF and lone CR. Match code points so a
// surrogate pair survives as one character and an isolated surrogate is dropped.
function xmlText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[^\t\n\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// A parser would turn literal line feeds and tabs in an attribute into spaces.
function xmlAttribute(value: string): string {
  return xmlText(value).replaceAll('\n', '&#10;').replaceAll('\t', '&#9;');
}

export function toOpml(roots: readonly ExportNode[], title: string): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${xmlText(title)}</title>`,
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
    const note = xmlAttribute(node.note ?? '');
    const outline = `${'  '.repeat(depth)}<outline text="${xmlAttribute(node.title)}"${note ? ` _note="${note}"` : ''}`;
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
