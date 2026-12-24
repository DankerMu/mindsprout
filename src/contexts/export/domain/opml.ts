import type { ExportNode } from './read-model';

const XML_ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

// Consume CR LF together and match Unicode code points so only isolated
// surrogates are dropped. A parser normalizes literal attribute whitespace.
function encodeXml(value: string, context: 'text' | 'attribute'): string {
  return value.replace(
    /\r\n|[&<>"]|[^\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,
    (char) => {
      if (char === '\t') return context === 'attribute' ? '&#9;' : '\t';
      if (char === '\n' || char.startsWith('\r')) return context === 'attribute' ? '&#10;' : '\n';
      // Remaining matches outside the entity table are forbidden by XML 1.0.
      return XML_ENTITIES[char] ?? '';
    },
  );
}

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
