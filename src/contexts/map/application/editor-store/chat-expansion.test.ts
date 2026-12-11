import { describe, expect, it } from 'vitest';
import {
  collapsedMap,
  currentMap,
  NOW,
  scriptedIds,
  type Store,
} from '../../../../../tests/support/editor-store';
import { FakeAiSource } from '../../../../../tests/support/generate-source';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import type { TreeOp } from '../../domain/tree-op';
import type { MindMap } from '../../domain/types';
import { createEditorStore } from './editor-store';

// chat-panel "Chat edits under a collapsed node expand it" (10.4): the chat session expands only the
// destination parent of an add_children or move_node, inside the turn's undo step. Expected maps
// are independent literals.

const NONE = { added: 0, updated: 0, deleted: 0, moved: 0 };

function setup(map: MindMap): { store: Store; source: FakeAiSource } {
  const source = new FakeAiSource();
  const store = createEditorStore({
    now: () => new Date(NOW),
    newId: scriptedIds('t1'),
    generateSource: source,
  });
  store.getState().load(map);
  return { store, source };
}

// Sends one message, streams `ops` and an optional text, ends with changes; returns the map before.
async function turn(
  { store, source }: { store: Store; source: FakeAiSource },
  ops: readonly TreeOp[],
  reply?: string,
): Promise<MindMap> {
  const before = currentMap(store);
  store.getState().setChatDraft('整理一下');
  const done = store.getState().sendChat();
  const run = source.chatRun(0);
  if (reply !== undefined) await run.pushEvent({ type: 'text', delta: reply });
  for (const op of ops) await run.push(op);
  await run.pushEvent({ type: 'changes', changes: NONE });
  await done;
  return before;
}

// One undo restores `before` (collapse state included), one redo reapplies `after`.
function expectOneStep(store: Store, before: MindMap, after: MindMap): void {
  expect(currentMap(store)).toStrictEqual(after);
  store.getState().undo();
  expect(currentMap(store)).toStrictEqual(before);
  expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true });
  store.getState().redo();
  expect(currentMap(store)).toStrictEqual(after);
}

// collapsedMap(): r ─ (p [collapsed] ─ (a, b), q)     f1 @ (10, 20) ─ fc ─ fcc     f2 @ (300, 200)
const FLOATING = [
  node('f1', [node('fc', [node('fcc')])], { position: { x: 10, y: 20 } }),
  node('f2', [], { position: { x: 300, y: 200 } }),
];

describe('chat edits under a collapsed node', () => {
  it('an add under a collapsed node expands it; one undo removes the child and collapses it', async () => {
    const chatting = setup(collapsedMap());
    chatting.store.getState().select('p');
    const before = await turn(chatting, [
      { op: 'add_children', parentId: 'p', children: [{ id: 'n', text: 'N' }] },
    ]);
    const after = mapOf(
      node('r', [node('p', [node('a'), node('b'), node('n')]), node('q')]),
      ...FLOATING,
    );
    expectOneStep(chatting.store, before, after);
  });

  it('a move into a collapsed node expands it; one undo moves the node back and collapses it', async () => {
    const chatting = setup(collapsedMap());
    const before = await turn(chatting, [{ op: 'move_node', id: 'q', newParentId: 'p' }]);
    const after = mapOf(node('r', [node('p', [node('a'), node('b'), node('q')])]), ...FLOATING);
    expectOneStep(chatting.store, before, after);
  });

  it('an add under a collapsed node after another op expands it within the same undo step', async () => {
    const chatting = setup(collapsedMap());
    const before = await turn(chatting, [
      { op: 'update_node', id: 'q', text: '先改' },
      { op: 'add_children', parentId: 'p', children: [{ id: 'n', text: 'N' }] },
    ]);
    const after = mapOf(
      node('r', [node('p', [node('a'), node('b'), node('n')]), node('q', [], { text: '先改' })]),
      ...FLOATING,
    );
    expectOneStep(chatting.store, before, after);
  });

  it("update_node of a collapsed node's own text leaves it collapsed", async () => {
    const chatting = setup(collapsedMap());
    const before = await turn(chatting, [{ op: 'update_node', id: 'p', text: '改名' }]);
    const after = mapOf(
      node('r', [node('p', [node('a'), node('b')], { collapsed: true, text: '改名' }), node('q')]),
      ...FLOATING,
    );
    expectOneStep(chatting.store, before, after);
  });

  it('a collapsed ancestor above the destination stays collapsed', async () => {
    // r ─ pp [collapsed] ─ nn
    const chatting = setup(mapOf(node('r', [node('pp', [node('nn')], { collapsed: true })])));
    const before = await turn(chatting, [
      { op: 'add_children', parentId: 'nn', children: [{ id: 'x', text: 'X' }] },
    ]);
    const after = mapOf(node('r', [node('pp', [node('nn', [node('x')])], { collapsed: true })]));
    expectOneStep(chatting.store, before, after);
  });

  it('update_node and delete_node under a collapsed node leave it collapsed', async () => {
    const chatting = setup(collapsedMap());
    const before = await turn(chatting, [
      { op: 'update_node', id: 'a', text: '改写' },
      { op: 'delete_node', id: 'b' },
    ]);
    const after = mapOf(
      node('r', [node('p', [node('a', [], { text: '改写' })], { collapsed: true }), node('q')]),
      ...FLOATING,
    );
    expectOneStep(chatting.store, before, after);
  });

  it('a detach out of a collapsed node expands nothing', async () => {
    const chatting = setup(collapsedMap());
    const position = { x: 50, y: 60 };
    const before = await turn(chatting, [
      { op: 'move_node', id: 'a', newParentId: null, position },
    ]);
    const after = mapOf(
      node('r', [node('p', [node('b')], { collapsed: true }), node('q')]),
      ...FLOATING,
      node('a', [], { position }),
    );
    expectOneStep(chatting.store, before, after);
  });

  it('a text-only turn with a collapsed node selected expands nothing and adds no undo step', async () => {
    const chatting = setup(collapsedMap());
    chatting.store.getState().select('p');
    await turn(chatting, [], '只是回答');
    expect(currentMap(chatting.store)).toStrictEqual(collapsedMap());
    expect(chatting.store.getState()).toMatchObject({ canUndo: false, generating: false });
    expect(chatting.source.chatRun(0).input.selectedIds).toStrictEqual(['p']);
  });
});
