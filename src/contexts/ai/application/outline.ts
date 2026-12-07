import type { OutlineNode } from '../domain/grow-request';

const OUTLINE_LEGEND =
  'Legend: <depth> [cN] <text>; outline text encoding: \\\\=backslash, \\r=CR, \\n=LF, \\x3C=<, \\x3E=>, \\x5B=[, \\x5D=]; cN aliases are direct children of the target; <<TARGET>> marks the target.';

function encodeOutlineText(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll('\r', '\\r')
    .replaceAll('\n', '\\n')
    .replaceAll('<', '\\x3C')
    .replaceAll('>', '\\x3E')
    .replaceAll('[', '\\x5B')
    .replaceAll(']', '\\x5D');
}

export interface RenderedOutline {
  text: string;
  aliases: string[];
  aliasToId: Map<string, string>;
}

interface PendingNode {
  node: OutlineNode;
  depth: number;
  alias: string | undefined;
}

function pushRoots(pending: PendingNode[], roots: readonly OutlineNode[]): void {
  for (let index = roots.length - 1; index >= 0; index -= 1) {
    const root = roots[index];
    if (root !== undefined) pending.push({ node: root, depth: 0, alias: undefined });
  }
}

function pushChildren(
  pending: PendingNode[],
  node: OutlineNode,
  depth: number,
  isTarget: boolean,
): void {
  for (let index = node.children.length - 1; index >= 0; index -= 1) {
    const child = node.children[index];
    if (child === undefined) continue;
    pending.push({
      node: child,
      depth: depth + 1,
      alias: isTarget ? `c${String(index + 1)}` : undefined,
    });
  }
}

function recordAliases(node: OutlineNode, aliases: string[], aliasToId: Map<string, string>): void {
  for (let index = 0; index < node.children.length; index += 1) {
    const child = node.children[index];
    if (child === undefined) continue;
    const childAlias = `c${String(index + 1)}`;
    aliases.push(childAlias);
    aliasToId.set(childAlias, child.id);
  }
}

// A depth prefix, rather than indentation, keeps both rendering work and output linear at any depth.
export function renderOutline(
  title: string,
  roots: readonly OutlineNode[],
  targetId: string,
): RenderedOutline {
  const lines = [`Map title: ${encodeOutlineText(title)}`, OUTLINE_LEGEND];
  const aliases: string[] = [];
  const aliasToId = new Map<string, string>();
  const pending: PendingNode[] = [];
  pushRoots(pending, roots);

  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) break;
    const { node, depth, alias } = current;
    const isTarget = node.id === targetId;
    const aliasPrefix = alias === undefined ? '' : `[${alias}] `;
    const targetMarker = isTarget ? ' <<TARGET>>' : '';
    lines.push(`${String(depth)} ${aliasPrefix}${encodeOutlineText(node.text)}${targetMarker}`);

    if (isTarget) recordAliases(node, aliases, aliasToId);
    pushChildren(pending, node, depth, isTarget);
  }

  return { text: lines.join('\n'), aliases, aliasToId };
}
