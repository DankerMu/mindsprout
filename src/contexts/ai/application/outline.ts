import type { OutlineNode } from '../domain/grow-request';

const OUTLINE_LEGEND =
  'Legend: <depth> [cN] <text>; outline text encoding: \\\\=backslash, \\r=CR, \\n=LF, \\x3C=<, \\x3E=>, \\x5B=[, \\x5D=]; cN aliases are direct children of the target; <<TARGET>> marks the target.';

export function encodeOutlineText(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll('\r', '\\r')
    .replaceAll('\n', '\\n')
    .replaceAll('<', '\\x3C')
    .replaceAll('>', '\\x3E')
    .replaceAll('[', '\\x5B')
    .replaceAll(']', '\\x5D');
}

interface OutlineTarget {
  text: string;
  children: { id: string; text: string }[];
}

export interface RenderedOutline {
  text: string;
  aliases: string[];
  aliasToId: Map<string, string>;
  target: OutlineTarget | undefined;
}

interface PendingNode {
  node: OutlineNode;
  depth: number;
  alias: string | undefined;
}

function pushRoots(pending: PendingNode[], roots: readonly OutlineNode[]): void {
  roots.reduceRight((stack, root) => {
    stack.push({ node: root, depth: 0, alias: undefined });
    return stack;
  }, pending);
}

function pushChildren(
  pending: PendingNode[],
  node: OutlineNode,
  depth: number,
  isTarget: boolean,
): void {
  node.children.reduceRight((stack, child, index) => {
    stack.push({
      node: child,
      depth: depth + 1,
      alias: isTarget ? `c${String(index + 1)}` : undefined,
    });
    return stack;
  }, pending);
}

function recordTarget(
  node: OutlineNode,
  aliases: string[],
  aliasToId: Map<string, string>,
): OutlineTarget {
  return {
    text: node.text,
    children: node.children.map((child, index) => {
      const alias = `c${String(index + 1)}`;
      aliases.push(alias);
      aliasToId.set(alias, child.id);
      return { id: child.id, text: child.text };
    }),
  };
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
  let target: OutlineTarget | undefined;
  const pending: PendingNode[] = [];
  pushRoots(pending, roots);

  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    const { node, depth, alias } = current;
    const isTarget = node.id === targetId;
    const aliasPrefix = alias === undefined ? '' : `[${alias}] `;
    const targetMarker = isTarget ? ' <<TARGET>>' : '';
    lines.push(`${String(depth)} ${aliasPrefix}${encodeOutlineText(node.text)}${targetMarker}`);

    if (isTarget) target = recordTarget(node, aliases, aliasToId);
    pushChildren(pending, node, depth, isTarget);
  }

  return { text: lines.join('\n'), aliases, aliasToId, target };
}
