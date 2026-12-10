import type { ChatNode } from '../domain/chat-tool';
import type { OutlineNode } from '../domain/grow-request';

const ENCODING_CLAUSE =
  'outline text encoding: \\\\=backslash, \\r=CR, \\n=LF, \\x3C=<, \\x3E=>, \\x5B=[, \\x5D=]';

const OUTLINE_LEGEND = `Legend: <depth> [cN] <text>; ${ENCODING_CLAUSE}; cN aliases are direct children of the target; <<TARGET>> marks the target.`;

const ADDRESSABLE_LEGEND = `Legend: <depth> [nN] <text> <markers>; ${ENCODING_CLAUSE}; nN aliases name every node; markers follow the text in this order: <<COLOR token>> is the node's colour, <<NOTE text>> is its note, <<HIDDEN NOTE>> marks a note that is not shown, <<SELECTED>> marks a node the user selected.`;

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

// Grow and node-scope Import: `[cN]` on the target's direct children, no notes or colours.
interface TargetForm {
  form: 'target';
  targetId: string;
}

// Chat: `[nN]` on every node, with colour, note and selection markers.
interface AddressableForm {
  form: 'addressable';
  selectedIds: readonly string[];
  hideNotes: boolean;
}

export interface RenderedOutline {
  text: string;
  aliases: string[];
  aliasToId: Map<string, string>;
  target: OutlineTarget | undefined;
}

// hiddenNoteIds: nodes whose note became `<<HIDDEN NOTE>>`; empty unless hideNotes.
type AddressableOutline = Omit<RenderedOutline, 'target'> & { hiddenNoteIds: Set<string> };

interface PendingNode<Node> {
  node: Node;
  depth: number;
  parent: Node | undefined;
  index: number;
}

function pushNodes<Node>(
  pending: PendingNode<Node>[],
  nodes: readonly Node[],
  depth: number,
  parent: Node | undefined,
): void {
  nodes.reduceRight((stack, node, index) => {
    stack.push({ node, depth, parent, index });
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

// Pre-order over the roots in order (roots[0] is the primary tree). An explicit stack, rather
// than recursion, keeps any depth off the JavaScript stack; a depth prefix, rather than
// indentation, keeps the output linear at any depth.
function walkOutline<Node extends { children: readonly Node[] }>(
  title: string,
  legend: string,
  roots: readonly Node[],
  renderLine: (visit: PendingNode<Node>) => string,
): string {
  const lines = [`Map title: ${encodeOutlineText(title)}`, legend];
  const pending: PendingNode<Node>[] = [];
  pushNodes(pending, roots, 0, undefined);

  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    lines.push(`${String(current.depth)} ${renderLine(current)}`);
    pushNodes(pending, current.node.children, current.depth + 1, current.node);
  }

  return lines.join('\n');
}

function renderTargetOutline(
  title: string,
  roots: readonly OutlineNode[],
  targetId: string,
): RenderedOutline {
  const aliases: string[] = [];
  const aliasToId = new Map<string, string>();
  let target: OutlineTarget | undefined;

  const text = walkOutline(title, OUTLINE_LEGEND, roots, ({ node, parent, index }) => {
    const aliasPrefix = parent?.id === targetId ? `[c${String(index + 1)}] ` : '';
    const encoded = `${aliasPrefix}${encodeOutlineText(node.text)}`;
    if (node.id !== targetId) return encoded;

    target = recordTarget(node, aliases, aliasToId);
    return `${encoded} <<TARGET>>`;
  });

  return { text, aliases, aliasToId, target };
}

function renderAddressableOutline(
  title: string,
  roots: readonly ChatNode[],
  { selectedIds, hideNotes }: AddressableForm,
): AddressableOutline {
  const selected = new Set(selectedIds);
  const aliases: string[] = [];
  const aliasToId = new Map<string, string>();
  const hiddenNoteIds = new Set<string>();

  const text = walkOutline(title, ADDRESSABLE_LEGEND, roots, ({ node }) => {
    const alias = `n${String(aliases.length + 1)}`;
    aliases.push(alias);
    aliasToId.set(alias, node.id);

    const isSelected = selected.has(node.id);
    const markers = [`[${alias}] ${encodeOutlineText(node.text)}`];
    if (node.color !== undefined) markers.push(`<<COLOR ${node.color}>>`);
    // An empty note is no note: it gets no marker and is never counted as hidden.
    if (node.note !== undefined && node.note !== '') {
      if (hideNotes && !isSelected) {
        hiddenNoteIds.add(node.id);
        markers.push('<<HIDDEN NOTE>>');
      } else {
        markers.push(`<<NOTE ${encodeOutlineText(node.note)}>>`);
      }
    }
    if (isSelected) markers.push('<<SELECTED>>');
    return markers.join(' ');
  });

  return { text, aliases, aliasToId, hiddenNoteIds };
}

export function renderOutline(
  title: string,
  roots: readonly OutlineNode[],
  options: TargetForm,
): RenderedOutline;
export function renderOutline(
  title: string,
  roots: readonly ChatNode[],
  options: AddressableForm,
): AddressableOutline;
export function renderOutline(
  title: string,
  roots: readonly ChatNode[],
  options: TargetForm | AddressableForm,
): RenderedOutline | AddressableOutline {
  return options.form === 'target'
    ? renderTargetOutline(title, roots, options.targetId)
    : renderAddressableOutline(title, roots, options);
}
