import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReactFlow, type NodeTypes } from '@xyflow/react';
import { describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import {
  failOnConsoleNoise,
  installControllableResizeObservers,
  mindNodeElement,
  nodeWrapper,
} from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { EditorSession, useEditorStoreApi } from '../editor/EditorSession';
import { EditorView } from '../editor/EditorView';
import type { MindFlowNode } from './flow-elements';
import { MindMapCanvas } from './MindMapCanvas';
import { MindNodeView } from './MindNodeView';

// Seam: the collapse control as MindMapCanvas renders it inside EditorView, with the real editor
// store (delta canvas-editing "Collapse control on the node", design D8). Unmeasured React Flow
// wrappers are visibility: hidden, so controls are queried by label, never by role.

failOnConsoleNoise();
installControllableResizeObservers();

// r ─ (a ─ (aa, ab ─ (aba, abb)), b (collapsed) ─ ba, c)
const MAP = mapOf(
  node('r', [
    node('a', [node('aa'), node('ab', [node('aba'), node('abb')])]),
    node('b', [node('ba')], { collapsed: true }),
    node('c'),
  ]),
);
const COLLAPSE = '折叠子节点';
const expandName = (count: number) => `展开子节点（已折叠 ${String(count)} 个节点）`;

function editor(map = MAP) {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession map={map} repository={new RecordingRepository()} generateSource={source}>
      <Probe />
      <EditorView />
    </EditorSession>,
  );
  const state = () => store.getState();
  return { store, state, source };
}

function controlOf(id: string): HTMLElement {
  const control = mindNodeElement(id).parentElement?.querySelector<HTMLElement>(':scope > button');
  if (control === null || control === undefined) throw new Error(`node ${id} has no control`);
  return control;
}

// A pointer activation: the press, then the click the browser sends after it.
function press(control: HTMLElement): boolean {
  const notPrevented = fireEvent.pointerDown(control);
  fireEvent.click(control);
  return notPrevented;
}

function spies(state: EditorState) {
  return {
    dispatch: vi.spyOn(state, 'dispatch'),
    select: vi.spyOn(state, 'select'),
    toggleSelect: vi.spyOn(state, 'toggleSelect'),
    setSelection: vi.spyOn(state, 'setSelection'),
    clearSelection: vi.spyOn(state, 'clearSelection'),
  };
}

describe('Ctrl/Cmd+. on the canvas', () => {
  function selected(ids = ['a']) {
    const view = editor();
    act(() => {
      view.state().setSelection(ids);
    });
    const canvas = screen.getByRole('region', { name: '思维导图画布' });
    canvas.focus();
    return { ...view, canvas, dispatch: vi.spyOn(view.state(), 'dispatch') };
  }

  it.each(['ctrlKey', 'metaKey'])('toggles one node per undo step with %s', (modifier) => {
    const { state, canvas, dispatch } = selected();
    const descendants = ['aa', 'ab', 'aba', 'abb'];
    const keys = { key: '.', [modifier]: true };
    expect(fireEvent.keyDown(canvas, keys)).toBe(false);
    expect(dispatch.mock.calls).toStrictEqual([[{ op: 'update_node', id: 'a', collapsed: true }]]);
    expect(state().selectedIds).toEqual(['a']);
    expect(controlOf('a').getAttribute('aria-label')).toBe(expandName(4));
    for (const id of descendants) expect(document.querySelector(`[data-id="${id}"]`)).toBeNull();
    expect(fireEvent.keyDown(canvas, keys)).toBe(false);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenLastCalledWith({ op: 'update_node', id: 'a', collapsed: false });
    expect(state().selectedIds).toEqual(['a']);
    expect(state().map?.roots).toStrictEqual(MAP.roots);
    for (const id of descendants) expect(nodeWrapper(id)).toBeTruthy();
    act(() => {
      state().undo();
    });
    expect(controlOf('a').textContent).toBe('4');
    act(() => {
      state().undo();
    });
    expect(state().map?.roots).toStrictEqual(MAP.roots);
    expect(state().canUndo).toBe(false);
  });

  const keys = { key: '.', ctrlKey: true };
  function inert(view: ReturnType<typeof selected>, target = view.canvas) {
    const before = view.state();
    const focus = document.activeElement;
    for (const chord of [keys, { key: '.', metaKey: true }]) {
      expect(fireEvent.keyDown(target, chord)).toBe(true);
    }
    expect(view.dispatch).not.toHaveBeenCalled();
    expect(view.state().map).toBe(before.map);
    expect(view.state().selectedIds).toEqual(before.selectedIds);
    expect(view.state().canUndo).toBe(false);
    expect(document.activeElement).toBe(focus);
  }

  it.each([[], ['c'], ['a', 'r']].map((ids) => ({ ids })))('ignores selection $ids', ({ ids }) => {
    const view = selected(ids);
    inert(view);
    act(() => {
      view.state().select('a');
    });
    expect(fireEvent.keyDown(view.canvas, keys)).toBe(false);
  });

  it('leaves modifiers, repeats and composition alone', () => {
    const view = selected();
    for (const chord of [
      { key: '.' },
      { ...keys, altKey: true },
      { ...keys, shiftKey: true },
      { ...keys, repeat: true },
      { ...keys, isComposing: true },
      { ...keys, keyCode: 229 },
    ])
      expect(fireEvent.keyDown(view.canvas, chord)).toBe(true);
    fireEvent.compositionStart(view.canvas);
    inert(view);
    fireEvent.compositionEnd(view.canvas);
    expect(fireEvent.keyDown(view.canvas, keys)).toBe(false);
  });

  it('leaves the selected node alone during Grow, even before the next render', async () => {
    const view = selected();
    let done!: Promise<void>;
    act(() => {
      done = view.state().grow('expand', 'a');
      expect(fireEvent.keyDown(view.canvas, keys)).toBe(true);
    });
    expect(view.state().generating).toBe(true);
    inert(view);
    view.source.growRun(0).finish();
    await act(() => done);
    expect(fireEvent.keyDown(view.canvas, keys)).toBe(false);
  });

  it.each(['对话消息', '节点备注', '节点标题'])('leaves focus and drafts in %s', (label) => {
    const view = selected();
    act(() => {
      if (label === '对话消息') view.state().setChatOpen(true);
      if (label === '节点标题') view.state().startEdit('a');
    });
    const field = screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(label);
    field.focus();
    fireEvent.change(field, { target: { value: '草稿' } });
    expect(document.activeElement).toBe(field);
    inert(view, field);
    inert(view);
    expect(field.value).toBe('草稿');
    if (label === '节点标题') fireEvent.keyDown(field, { key: 'Escape' });
    else fireEvent.change(field, { target: { value: '' } });
    act(() => {
      view.canvas.focus();
    });
    expect(fireEvent.keyDown(view.canvas, keys)).toBe(false);
  });

  it('leaves the empty-canvas topic form alone', () => {
    const { state } = editor(mapOf(node('r')));
    const topic = screen.getByRole('textbox', { name: '主题' });
    topic.focus();
    fireEvent.keyDown(topic, keys);
    expect(document.activeElement).toBe(topic);
    expect(state().canUndo).toBe(false);
    expect(state().map?.roots).toEqual([node('r')]);
    act(() => {
      state().load(MAP);
      state().select('a');
    });
    const canvas = screen.getByRole('region', { name: '思维导图画布' });
    canvas.focus();
    expect(fireEvent.keyDown(canvas, keys)).toBe(false);
  });

  it('does not act under an open context menu or import dialog', async () => {
    const view = selected();
    fireEvent.contextMenu(nodeWrapper('a'), { clientX: 120, clientY: 90 });
    const menu = await screen.findByRole('menu', { name: '节点菜单' });
    inert(view, menu);
    inert(view);
    fireEvent.click(screen.getByRole('menuitem', { name: '导入文本…' }));
    const cancel = await screen.findByRole('button', { name: '取消' });
    cancel.focus();
    inert(view, cancel);
    inert(view);
    fireEvent.click(cancel);
    expect(fireEvent.keyDown(view.canvas, keys)).toBe(false);
  });

  it('does not act while the header export menu is open', async () => {
    const view = selected();
    fireEvent.click(screen.getByRole('button', { name: '导出' }));
    const menu = await screen.findByRole('menu', { name: '导出' });
    inert(view, menu);
    inert(view);
    fireEvent.keyDown(menu, { key: 'Escape' });
    act(() => {
      view.canvas.focus();
    });
    expect(fireEvent.keyDown(view.canvas, keys)).toBe(false);
  });
});

describe('CollapseControl states', () => {
  it('names an expanded node with children 折叠子节点 and shows only an aria-hidden mark', () => {
    editor();
    const control = controlOf('a');

    expect(screen.getAllByLabelText(COLLAPSE)).toStrictEqual([
      controlOf('r'),
      control,
      controlOf('ab'),
    ]);
    expect(control.textContent).toBe('');
    expect(control.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(control.hasAttribute('aria-pressed')).toBe(false);
  });

  it('names a collapsed node by its hidden count and shows the count', () => {
    editor();
    const control = screen.getByLabelText(expandName(1));

    expect(control).toBe(controlOf('b'));
    expect(control.textContent).toBe('1');
    expect(control.classList.contains('invisible')).toBe(false);
  });

  it('renders no control on a leaf, selected or not', () => {
    const { state } = editor();
    const leaf = () => mindNodeElement('c').parentElement?.querySelector(':scope > button');

    expect(leaf()).toBeNull();
    act(() => {
      state().select('c');
    });
    expect(leaf()).toBeNull();
  });

  it('hides the mark of an unselected expanded node and shows it once the node is selected', () => {
    const { state } = editor();

    expect(controlOf('a').classList.contains('invisible')).toBe(true);
    act(() => {
      state().select('a');
    });
    expect(controlOf('a').classList.contains('invisible')).toBe(false);
    // A bare `visible` would show through the unmeasured wrapper's visibility: hidden.
    expect(controlOf('a').classList.contains('visible')).toBe(false);
  });

  it('puts the control beside the box: no interactive element inside the box', () => {
    editor();

    for (const id of ['r', 'a', 'b']) {
      const box = mindNodeElement(id);
      expect(box.querySelectorAll('button, [role="button"]')).toHaveLength(0);
      expect(box.contains(controlOf(id))).toBe(false);
      expect(controlOf(id).parentElement).toBe(box.parentElement);
    }
  });
});

describe('CollapseControl activation', () => {
  it('collapses an expanded node with one update_node and one undo step', () => {
    const { state } = editor();
    const calls = spies(state());

    expect(press(controlOf('a'))).toBe(false);

    expect(calls.dispatch.mock.calls).toStrictEqual([
      [{ op: 'update_node', id: 'a', collapsed: true }],
    ]);
    expect(screen.getByLabelText(expandName(4)).textContent).toBe('4');
    act(() => {
      state().undo();
    });
    expect(state().map?.roots).toStrictEqual(MAP.roots);
    expect(state().canUndo).toBe(false);
  });

  it('expands a collapsed node and keeps the selection and focus off the control', () => {
    const { state } = editor();
    act(() => {
      state().select('c');
    });
    const calls = spies(state());
    const control = controlOf('b');

    press(control);

    expect(calls.dispatch.mock.calls).toStrictEqual([
      [{ op: 'update_node', id: 'b', collapsed: false }],
    ]);
    for (const setter of [
      calls.select,
      calls.toggleSelect,
      calls.setSelection,
      calls.clearSelection,
    ])
      expect(setter).not.toHaveBeenCalled();
    expect(state().selectedIds).toStrictEqual(['c']);
    expect(document.activeElement).not.toBe(controlOf('b'));
    expect(document.activeElement).toBe(screen.getByRole('region', { name: '思维导图画布' }));
  });

  it('ignores a click without its press and a double click reaches no title editor', () => {
    const { state } = editor();
    const calls = spies(state());

    fireEvent.click(controlOf('a'));
    fireEvent.doubleClick(controlOf('a'));

    expect(calls.dispatch).not.toHaveBeenCalled();
    expect(state().editing).toBeNull();
    expect(state().selectedIds).toStrictEqual([]);
  });

  it('is inert while an AI session locks tree editing', () => {
    const { store, state } = editor();
    act(() => {
      store.setState({ generating: true });
    });
    const calls = spies(state());

    expect(() => press(controlOf('b'))).not.toThrow();

    expect(calls.dispatch).not.toHaveBeenCalled();
    expect(state().map?.roots).toStrictEqual(MAP.roots);
    expect(state().canUndo).toBe(false);
  });

  it('is inert while a title is edited, and a press made then stays inert', () => {
    const { state } = editor();
    act(() => {
      state().startEdit('c');
    });
    const calls = spies(state());

    expect(fireEvent.pointerDown(controlOf('b'))).toBe(false);
    expect(state().editing?.id).toBe('c');
    act(() => {
      state().cancelEdit();
    });
    fireEvent.click(controlOf('b'));

    expect(calls.dispatch).not.toHaveBeenCalled();
    expect(state().map?.roots).toStrictEqual(MAP.roots);
    expect(state().canUndo).toBe(false);
  });

  it('moves focus to the canvas before it dispatches, so a pending blur commit lands first', () => {
    const { state } = editor();
    const region = screen.getByRole('region', { name: '思维导图画布' });
    const order: string[] = [];
    const focus = region.focus.bind(region);
    vi.spyOn(region, 'focus').mockImplementation((options) => {
      order.push('focus');
      focus(options);
    });
    vi.spyOn(state(), 'dispatch').mockImplementation(() => {
      order.push('dispatch');
    });

    press(controlOf('a'));

    expect(order).toStrictEqual(['focus', 'dispatch']);
  });

  it('keeps a note draft typed on N and collapses N after it, as two undo steps', () => {
    const { state } = editor();
    act(() => {
      state().select('a');
    });
    const note = screen.getByLabelText<HTMLTextAreaElement>('节点备注');
    note.focus();
    fireEvent.change(note, { target: { value: '草稿' } });

    press(controlOf('a'));

    expect(state().map?.roots[0]?.children[0]).toMatchObject({ note: '草稿', collapsed: true });
    act(() => {
      state().undo();
    });
    expect(state().map?.roots[0]?.children[0]?.note).toBe('草稿');
    expect(state().map?.roots[0]?.children[0]?.collapsed).toBeUndefined();
  });

  it('arms only on a primary-button press that is not cancelled', () => {
    const { state } = editor();
    const calls = spies(state());

    fireEvent.pointerDown(controlOf('a'), { button: 2 });
    fireEvent.click(controlOf('a'));
    fireEvent.pointerDown(controlOf('a'));
    fireEvent.pointerCancel(controlOf('a'));
    fireEvent.click(controlOf('a'));

    expect(calls.dispatch).not.toHaveBeenCalled();
  });

  it('is inert while Space holds the hand-pan, and acts again once it is released', () => {
    const { state } = editor();
    const calls = spies(state());

    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    press(controlOf('a'));
    expect(calls.dispatch).not.toHaveBeenCalled();
    fireEvent.keyUp(window, { key: ' ', code: 'Space' });
    press(controlOf('a'));

    expect(calls.dispatch.mock.calls).toStrictEqual([
      [{ op: 'update_node', id: 'a', collapsed: true }],
    ]);
  });

  it('is not a Tab stop', async () => {
    render(<MindMapCanvas map={MAP} />);
    const controls = [controlOf('r'), controlOf('a'), controlOf('b')];
    const user = userEvent.setup();
    const reached = new Set<Element | null>();

    for (const control of controls) expect(control.tabIndex).toBe(-1);
    for (let step = 0; step < 12; step += 1) {
      await user.tab();
      reached.add(document.activeElement);
    }

    for (const control of controls) expect(reached.has(control)).toBe(false);
  });
});

// Outside MindMapCanvas there is no store context: the control renders and does nothing.
const STANDALONE_TYPES: NodeTypes = { mindNode: MindNodeView };

describe('CollapseControl outside MindMapCanvas', () => {
  it('renders the count and stays inert without a store', () => {
    const nodes: MindFlowNode[] = [
      {
        id: 'n',
        type: 'mindNode',
        position: { x: 0, y: 0 },
        data: {
          text: '节点',
          color: null,
          hasNote: false,
          hiddenCount: 2,
          hasChildren: true,
          isRoot: false,
        },
      },
    ];
    render(<ReactFlow nodes={nodes} nodeTypes={STANDALONE_TYPES} />);
    const control = controlOf('n');

    expect(() => press(control)).not.toThrow();
    expect(control.textContent).toBe('2');
  });
});

describe('layout changes in the open editor', () => {
  it('keeps selection and logical navigation while controls face outward, even when collapsed', () => {
    const { state } = editor();
    const canvas = screen.getByRole('region', { name: '思维导图画布' });
    act(() => {
      state().select('b');
    });
    for (const [layout, root, branch] of [
      ['TB', 'top-full', 'top-full'],
      ['BOTH', 'left-full', 'right-full'],
      ['LR', 'left-full', 'left-full'],
    ] as const) {
      act(() => {
        state().setLayout(layout);
      });
      expect(state().selectedIds).toEqual(['b']);
      expect(controlOf('r').classList.contains(root)).toBe(true);
      expect(controlOf('a').classList.contains(root)).toBe(true);
      expect(controlOf('b').classList.contains(branch)).toBe(true);
      expect(controlOf('b').getAttribute('aria-label')).toBe(expandName(1));
      expect(controlOf('b').textContent).toBe('1');
      for (const [key, target] of [
        ['ArrowLeft', 'r'],
        ['ArrowRight', 'a'],
        ['ArrowDown', 'b'],
      ] as const) {
        fireEvent.keyDown(canvas, { key });
        expect(state().selectedIds).toEqual([target]);
      }
    }
  });

  it('updates the same visible node on a branch reassignment and undo', () => {
    const { state } = editor({ ...MAP, layout: 'BOTH' });
    const control = controlOf('b');
    expect(control.classList.contains('right-full')).toBe(true);
    act(() => {
      state().dispatch({ op: 'delete_node', id: 'a' });
    });
    expect(controlOf('b')).toBe(control);
    expect(control.classList.contains('left-full')).toBe(true);
    act(() => {
      state().undo();
    });
    expect(control.classList.contains('right-full')).toBe(true);
    act(() => {
      press(control);
    });
    expect(mindNodeElement('ba').textContent).toBe('BA');
    expect(controlOf('b').classList.contains('right-full')).toBe(true);
  });
});
