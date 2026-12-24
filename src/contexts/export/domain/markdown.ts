import type { ExportNode } from './read-model';

// One rule for every title and every note line (D2). Escaping the colon and
// the dot after www also prevents GFM from auto-linking a bare web address.
function escapeLine(line: string): string {
  return line
    .replace(/^[ \t]+/, '')
    .replace(/[\\`*_[\]<>#&~=$%|^:]/g, '\\$&')
    .replace(/(www)\./gi, '$1\\.')
    .replace(/^[-+]/, '\\$&')
    .replace(/^(\d+)([.)])/, '$1\\$2');
}

export function toMarkdown(roots: readonly ExportNode[]): string {
  const lines: string[] = [];
  function blankLine(): void {
    if (lines.at(-1)) lines.push('');
  }

  function writeNote(note: string, indent: string): void {
    const text = note.split(/\r\n?|\n/).map(escapeLine);
    if (!text.some(Boolean)) return;
    blankLine();
    for (const line of text) {
      if (line) lines.push(indent + line);
      else blankLine();
    }
    blankLine();
  }

  // Visit parents before children without recursing or reordering the input.
  const pending = roots.map((node) => ({ node, depth: 0 })).reverse();
  for (let current = pending.pop(); current; current = pending.pop()) {
    const { node, depth } = current;
    const indent = '  '.repeat(depth);
    const marker = depth === 0 ? '#' : indent.slice(2) + '-';
    const title = escapeLine(node.title.replace(/\r\n?|\n/g, ' '));
    if (depth === 0) blankLine();
    lines.push(title ? marker + ' ' + title : marker);
    if (depth === 0) blankLine();
    if (node.note) writeNote(node.note, indent);
    for (const child of [...node.children].reverse()) {
      pending.push({ node: child, depth: depth + 1 });
    }
  }

  // A single empty final entry contributes just the terminating LF.
  blankLine();
  return lines.join('\n');
}
