import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import {
  borderBoxEntry,
  canvasObserverOf,
  failOnConsoleNoise,
  installControllableResizeObservers,
  mindNodeElement,
  nodeWrapper,
  renderedPosition,
} from '../../../tests/support/canvas';
import { mapOf, node, nodeIn } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { EditorSession, useEditorStoreApi } from '../editor/EditorSession';
import { EditorView } from '../editor/EditorView';
import { MindMapCanvas } from './MindMapCanvas';

failOnConsoleNoise();
const observers = installControllableResizeObservers();
const MAP = mapOf(
  node('r', [
    node('a', [node('aa'), node('ab', [node('aba'), node('abb')])]),
    node('b', [node('ba')]),
    node('c', [node('ca')]),
  ]),
  node('f', [node('fc')], { position: { x: 700.25, y: 200.75 } }),
);
function setup(map = MAP) {
  let store: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  const view = render(
    <EditorSession map={map} repository={new RecordingRepository()}>
      <Probe />
      <EditorView />
      <button type="button">外部</button>
    </EditorSession>,
  );
  return { ...view, state: () => store.getState() };
}
function open(id: string) {
  fireEvent.contextMenu(nodeWrapper(id), { clientX: 130, clientY: 100 });
}
function item(label: string) {
  return screen.getByRole('menuitem', { name: label });
}
const disabled = (label: string) => item(label).getAttribute('aria-disabled') === 'true';
const TEN = [
  '添加子节点',
  '添加兄弟节点',
  '重命名',
  '删除',
  '折叠子节点',
  '设置颜色',
  '编辑备注',
  '脱离为浮动节点',
  'AI 生长',
  '导入文本…',
];
// Each item of the node menu with its accessible name (the shortcut text is aria-hidden).
function menuItems() {
  const menu = screen.getByRole('menu', { name: '节点菜单' });
  return within(menu)
    .getAllByRole('menuitem')
    .map((element) => ({
      name: [...element.childNodes]
        .filter((child) => !(child instanceof Element && child.hasAttribute('aria-hidden')))
        .map((child) => child.textContent)
        .join(''),
      disabled: element.getAttribute('aria-disabled') === 'true',
    }));
}

describe('opening at the pointer', () => {
  it('anchors the menu at the pressed point for the node React Flow reports', async () => {
    setup();
    open('ab');
    const menu = screen.getByRole('menu', { name: '节点菜单' });
    const positioner = menu.parentElement;
    await waitFor(() => {
      expect(positioner?.style.transform).toBe('translate(130px, 100px)');
      expect(document.activeElement).toBe(menu);
    });
    expect(disabled('添加兄弟节点')).toBe(false);
    fireEvent.click(item('折叠子节点'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.querySelector('[data-id="aba"]')).toBeNull();
  });

  it.each([
    ['a tree node', 'ab', []],
    ['the primary root', 'r', ['添加兄弟节点', '删除', '脱离为浮动节点']],
    ['a floating root', 'f', ['添加兄弟节点', '脱离为浮动节点']],
  ])('lists the ten items in order for %s', (_, id, disabledItems) => {
    setup();
    open(id);
    expect(menuItems()).toStrictEqual(
      TEN.map((name) => ({ name, disabled: disabledItems.includes(name) })),
    );
  });

  it('marks only the two submenu parents with a decorative arrow', () => {
    setup();
    open('ab');
    for (const label of TEN) {
      const arrows = item(label).querySelectorAll('svg[aria-hidden="true"]').length;
      expect([label, arrows]).toStrictEqual([
        label,
        ['设置颜色', 'AI 生长'].includes(label) ? 1 : 0,
      ]);
      expect(item(label).getAttribute('aria-haspopup')).toBe(arrows === 1 ? 'menu' : null);
    }
  });
});

describe('context menu through the editor', () => {
  it('preserves selection on opening and collapses only the target with one undo', () => {
    const { state } = setup();
    act(() => {
      state().setSelection(['a', 'b', 'c']);
    });
    open('a');
    expect(state().selectedIds).toEqual(['a', 'b', 'c']);
    fireEvent.click(item('折叠子节点'));
    expect(state().map?.roots[0]?.children.map((child) => child.collapsed === true)).toEqual([
      true,
      false,
      false,
    ]);
    expect(document.querySelector('[data-id="aa"]')).toBeNull();
    expect(nodeWrapper('a').textContent).toContain('4');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(state().menuTargetId).toBeNull();
    act(() => {
      state().undo();
    });
    expect(state().map?.roots).toEqual(MAP.roots);
    expect(state().canUndo).toBe(false);
    expect(renderedPosition('aa').x).toBeGreaterThan(0);
  });
});

it('names each color in Chinese and keeps its swatch decorative', () => {
  setup();
  open('a');
  fireEvent.click(item('设置颜色'));
  const colors = within(screen.getByRole('menu', { name: '设置颜色' }));
  expect(colors.getAllByRole('menuitem')).toHaveLength(7);
  for (const [label, token] of [
    ['红', 'red'],
    ['橙', 'orange'],
    ['黄', 'yellow'],
    ['绿', 'green'],
    ['蓝', 'blue'],
    ['紫', 'purple'],
  ] as const) {
    const choice = colors.getByRole('menuitem', { name: label });
    const swatch = choice.querySelector<HTMLElement>('[aria-hidden="true"]');
    expect(swatch?.classList.contains(`mind-node--color-${token}`)).toBe(true);
    expect(swatch?.textContent).toBe('');
    expect(swatch?.tabIndex).toBe(-1);
    expect(swatch?.hasAttribute('tabindex')).toBe(false);
  }
  const clear = colors.getByRole('menuitem', { name: '无颜色' });
  expect(clear.childElementCount).toBe(0);
});

it('gives each swatch the colour classes of a node in that colour', () => {
  const palette = [
    ['红', 'red'],
    ['橙', 'orange'],
    ['黄', 'yellow'],
    ['绿', 'green'],
    ['蓝', 'blue'],
    ['紫', 'purple'],
  ] as const;
  setup(
    mapOf(
      node(
        'r',
        palette.map(([, color]) => node(color, [], { color })),
      ),
    ),
  );
  open('r');
  fireEvent.click(item('设置颜色'));
  const colors = within(screen.getByRole('menu', { name: '设置颜色' }));
  const colourClasses = (element: Element | null) =>
    [...(element?.classList ?? [])].filter((name) => /^(bg|text)-node-|^mind-node--/.test(name));
  for (const [label, color] of palette) {
    const swatch = colors.getByRole('menuitem', { name: label }).querySelector('[aria-hidden]');
    expect(colourClasses(swatch)).toStrictEqual([
      `mind-node--color-${color}`,
      `bg-node-${color}`,
      `text-node-${color}-foreground`,
    ]);
    expect(colourClasses(swatch)).toStrictEqual(colourClasses(mindNodeElement(color)));
  }
});

it.each(['a', 'aa'])('keeps the collapse hint out of the item name on %s', (id) => {
  setup();
  for (const label of ['折叠子节点', '展开子节点']) {
    open(id);
    const entry = item(label);
    expect(within(entry).getByText('Ctrl/Cmd+.').getAttribute('aria-hidden')).toBe('true');
    const names = TEN.map((name, i) => (i === 4 ? label : name));
    expect(menuItems().map(({ name }) => name)).toEqual(names);
    fireEvent.click(entry);
  }
});

it('shows the Grow child shortcut without adding it to the accessible name', () => {
  setup();
  open('a');
  fireEvent.click(item('AI 生长'));
  const grow = within(screen.getByRole('menu', { name: 'AI 生长' }));
  const expand = grow.getByRole('menuitem', { name: '展开' });
  const shortcut = within(expand).getByText('Ctrl/Cmd+Enter');
  expect(shortcut.getAttribute('aria-hidden')).toBe('true');
  expect(shortcut.dataset.slot).toBe('dropdown-menu-shortcut');
  expect(grow.getByRole('menuitem', { name: '换个角度' }).textContent).toBe('换个角度');
});

it('applies blue to the complete nested selection in one undoable history group', () => {
  const initial = mapOf(
    node('r', [
      node('a', [node('aa'), node('ab', [], { color: 'green' })], { color: 'red' }),
      node('b', [], { color: 'purple' }),
      node('c', [], { color: 'orange' }),
    ]),
  );
  const before = structuredClone(initial);
  const { state } = setup(initial);
  act(() => {
    state().setSelection(['a', 'aa', 'b']);
  });
  open('a');
  expect(state().canUndo).toBe(false);
  fireEvent.click(item('设置颜色'));
  expect(state().map).toStrictEqual(before);
  expect(state().canUndo).toBe(false);
  fireEvent.click(item('蓝'));

  expect(state().map).toStrictEqual(
    mapOf(
      node('r', [
        node('a', [node('aa', [], { color: 'blue' }), node('ab', [], { color: 'green' })], {
          color: 'blue',
        }),
        node('b', [], { color: 'blue' }),
        node('c', [], { color: 'orange' }),
      ]),
    ),
  );
  expect(state().selectedIds).toEqual(['a', 'aa', 'b']);
  expect(state().canUndo).toBe(true);
  expect(state().groupOpen).toBe(false);
  expect(screen.queryByRole('menu')).toBeNull();
  act(() => {
    state().undo();
  });
  expect(state().map).toStrictEqual(before);
  expect(state().canUndo).toBe(false);
  expect(state().canRedo).toBe(true);
});

it('owns submenu keyboard focus without dispatching or adding history', async () => {
  const { state } = setup();
  open('a');
  const trigger = item('设置颜色');
  act(() => {
    trigger.focus();
  });

  for (const back of ['ArrowLeft', 'Escape']) {
    fireEvent.keyDown(trigger, { key: 'ArrowRight' });
    const child = await screen.findByRole('menu', { name: '设置颜色' });
    const red = within(child).getByRole('menuitem', { name: '红' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    // jsdom has no layout, so Base UI's move into the opened submenu is left to the e2e specs.
    act(() => {
      red.focus();
    });
    fireEvent.keyDown(red, { key: 'ArrowDown' });
    const orange = within(child).getByRole('menuitem', { name: '橙' });
    expect(document.activeElement).toBe(orange);
    expect(state().map).toBe(MAP);
    expect(state().canUndo).toBe(false);

    fireEvent.keyDown(orange, { key: back });
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: '设置颜色' })).toBeNull();
    });
    expect(screen.getByRole('menu', { name: '节点菜单' })).toBeDefined();
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
    expect(state().menuTargetId).toBe('a');
    expect(state().map).toBe(MAP);
    expect(state().canUndo).toBe(false);
    expect(state().groupOpen).toBe(false);
  }

  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('region'));
  expect(state().menuTargetId).toBeNull();
  expect(state().map).toBe(MAP);
  expect(state().canUndo).toBe(false);
});

it('clears mixed nested colors in one reversible history entry', () => {
  const initial = mapOf(
    node('r', [
      node('a', [node('aa', [], { color: 'purple' })], { color: 'red' }),
      node('b'),
      node('c', [], { color: 'orange' }),
    ]),
  );
  const cleared = mapOf(
    node('r', [node('a', [node('aa')]), node('b'), node('c', [], { color: 'orange' })]),
  );
  const { state } = setup(initial);
  act(() => {
    state().setSelection(['a', 'aa', 'b']);
  });
  open('a');
  fireEvent.click(item('设置颜色'));
  fireEvent.click(item('无颜色'));
  expect(state().map).toStrictEqual(cleared);
  expect(state().selectedIds).toEqual(['a', 'aa', 'b']);
  expect(state().canUndo).toBe(true);
  expect(state().groupOpen).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(state().map).toStrictEqual(initial);
  expect(state().canUndo).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '重做' }));
  expect(state().map).toStrictEqual(cleared);
  expect(state().canRedo).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(state().map).toStrictEqual(initial);
  expect(state().canUndo).toBe(false);
});

it('colors unselected primary and floating roots without replacing the selection', () => {
  const root = node('r', [node('a', [], { color: 'red' }), node('b')]);
  const floating = node('f', [node('fc')], { position: { x: 700, y: 200 } });
  const initial = mapOf(root, floating);
  const { state } = setup(initial);
  act(() => {
    state().setSelection(['a', 'b']);
  });
  for (const [id, expected] of [
    ['r', mapOf({ ...root, color: 'purple' }, floating)],
    ['f', mapOf(root, { ...floating, color: 'purple' })],
  ] as const) {
    open(id);
    fireEvent.click(item('设置颜色'));
    fireEvent.click(item('紫'));
    expect(state().map).toStrictEqual(expected);
    expect(state().selectedIds).toEqual(['a', 'b']);
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(state().map).toStrictEqual(initial);
    expect(state().canUndo).toBe(false);
  }
});

it('uses the selection at child activation rather than submenu opening', () => {
  const initial = mapOf(node('r', [node('a', [node('aa')]), node('b'), node('c')]));
  const { state } = setup(initial);
  act(() => {
    state().setSelection(['a', 'b']);
  });
  open('a');
  fireEvent.click(item('设置颜色'));
  const blue = item('蓝');
  act(() => {
    state().setSelection(['a', 'aa', 'c']);
    fireEvent.click(blue);
  });
  expect(state().map).toStrictEqual(
    mapOf(
      node('r', [
        node('a', [node('aa', [], { color: 'blue' })], { color: 'blue' }),
        node('b'),
        node('c', [], { color: 'blue' }),
      ]),
    ),
  );
  expect(state().selectedIds).toEqual(['a', 'aa', 'c']);
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(state().map).toStrictEqual(initial);
  expect(state().canUndo).toBe(false);
});

it.each(['map replacement', 'editing', 'new target'])(
  'refuses a stale color child after %s before React renders',
  (reason) => {
    const { state } = setup();
    open('a');
    fireEvent.click(item('设置颜色'));
    const stale = item('蓝');
    act(() => {
      if (reason === 'map replacement') state().load({ ...MAP, id: 'replacement' });
      if (reason === 'editing') state().startEdit('b');
      if (reason === 'new target') state().openMenu('b');
      const before = state();
      fireEvent.click(stale);
      expect(state()).toBe(before);
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(state().canUndo).toBe(false);
    expect(state().groupOpen).toBe(false);
    if (reason === 'new target') expect(state().menuTargetId).toBe('b');
  },
);

it('activates a colour with Space once, closes on Tab and dismisses both levels outside', async () => {
  const { state } = setup();
  open('a');
  fireEvent.click(item('设置颜色'));
  const red = await screen.findByRole('menuitem', { name: '红' });
  act(() => {
    red.focus();
  });
  fireEvent.keyDown(red, { key: ' ' });
  fireEvent.keyUp(red, { key: ' ' });
  expect(nodeIn(state().map ?? MAP, 'a').color).toBe('red');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('region'));
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(state().map).toStrictEqual(MAP);
  expect(state().canUndo).toBe(false);

  for (const opened of ['menu', 'submenu']) {
    open('a');
    if (opened === 'submenu') fireEvent.click(item('设置颜色'));
    const focused = await screen.findByRole('menuitem', {
      name: opened === 'menu' ? '删除' : '红',
    });
    expect(fireEvent.keyDown(focused, { key: 'Tab' })).toBe(false);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('region'));
    expect(state().menuTargetId).toBeNull();
  }
  open('a');
  fireEvent.click(item('设置颜色'));
  const stale = await screen.findByRole('menuitem', { name: '蓝' });
  const outside = screen.getByRole('button', { name: '外部' });
  fireEvent.pointerDown(outside);
  fireEvent.mouseDown(outside);
  fireEvent.click(stale);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(state().map).toStrictEqual(MAP);
  expect(state().canUndo).toBe(false);
  expect(state().groupOpen).toBe(false);
});

it('activates exactly once with Enter and leaves focus in the title editor', () => {
  const { state } = setup();
  fireEvent.click(nodeWrapper('a'));
  open('a');
  const add = item('添加子节点');
  fireEvent.keyDown(add, { key: 'Enter' });
  expect(state().map?.roots[0]?.children[0]?.children).toHaveLength(3);
  expect(state().editing?.created).toBe(true);
  expect(document.activeElement).toBe(screen.getByLabelText('节点标题'));
  fireEvent.click(add);
  expect(state().map?.roots[0]?.children[0]?.children).toHaveLength(3);
});

it.each(['r', 'f'])(
  'disables exact root operations on %s without selection or history changes',
  (id) => {
    const { state } = setup();
    act(() => {
      state().setSelection(['a', 'b']);
    });
    open(id);
    expect(disabled('添加兄弟节点')).toBe(true);
    expect(disabled('脱离为浮动节点')).toBe(true);
    expect(disabled('删除')).toBe(id === 'r');
    fireEvent.click(item('添加兄弟节点'));
    fireEvent.click(item('脱离为浮动节点'));
    if (id === 'r') fireEvent.click(item('删除'));
    expect(state().map).toBe(MAP);
    expect(state().selectedIds).toEqual(['a', 'b']);
    expect(state().canUndo).toBe(false);
    fireEvent.keyDown(item('添加子节点'), { key: 'Escape' });
    expect(state().menuTargetId).toBeNull();
    expect(state().selectedIds).toEqual(['a', 'b']);
    expect(document.activeElement).toBe(screen.getByRole('region'));
  },
);

it.each(['添加子节点', '添加兄弟节点', '重命名'])(
  'focuses the input for %s and commits through the existing lifecycle',
  (label) => {
    const { state } = setup();
    act(() => {
      state().setSelection(['a', 'b', 'c']);
    });
    open('b');
    fireEvent.click(item(label));
    const input = screen.getByLabelText<HTMLInputElement>('节点标题');
    expect(document.activeElement).toBe(input);
    expect(state().menuTargetId).toBeNull();
    if (label === '重命名') expect(state().selectedIds).toEqual(['a', 'b', 'c']);
    const id = state().editing?.id;
    fireEvent.change(input, { target: { value: '菜单输入' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const map = state().map;
    if (map === null) throw new Error('missing map');
    const children = nodeIn(map, 'r').children;
    if (label === '添加兄弟节点')
      expect(children.map((child) => child.id)).toEqual(['a', 'b', id, 'c']);
    if (label === '添加子节点')
      expect(children[1]?.children.map((child) => child.text)).toEqual(['BA', '菜单输入']);
    if (label === '重命名')
      expect(children.map((child) => child.text)).toEqual(['A', '菜单输入', 'C']);
    act(() => {
      state().undo();
    });
    expect(state().map?.roots).toEqual(MAP.roots);
    expect(state().canUndo).toBe(false);
  },
);

it.each(['a', 'f'])('deletes using selected versus unselected target %s', (id) => {
  const { state } = setup();
  act(() => {
    state().setSelection(['a', 'b', 'c']);
  });
  open(id);
  fireEvent.click(item('删除'));
  expect(state().map?.roots[0]?.children.map((child) => child.id)).toEqual(
    id === 'a' ? [] : ['a', 'b', 'c'],
  );
  expect(state().map?.roots.map((root) => root.id)).toEqual(id === 'a' ? ['r', 'f'] : ['r']);
  act(() => {
    state().undo();
  });
  expect(state().map?.roots).toEqual(MAP.roots);
  expect(state().canUndo).toBe(false);
});

it('detaches at the rendered target position and ignores other selected nodes', () => {
  const { state } = setup();
  act(() => {
    state().setSelection(['a', 'b', 'c']);
  });
  const position = renderedPosition('b');
  open('b');
  fireEvent.click(item('脱离为浮动节点'));
  expect(state().map?.roots.at(-1)).toEqual({ ...nodeIn(MAP, 'b'), position });
  expect(renderedPosition('b')).toEqual(position);
  act(() => {
    state().undo();
  });
  expect(state().map?.roots).toEqual(MAP.roots);
  expect(state().canUndo).toBe(false);
});

describe('auto-repeated Enter and Space', () => {
  it('leave a focused colour unchosen and its submenu open', async () => {
    const { state } = setup();
    open('a');
    fireEvent.click(item('设置颜色'));
    const red = await screen.findByRole('menuitem', { name: '红' });
    act(() => {
      red.focus();
    });
    expect(fireEvent.keyDown(red, { key: 'Enter', repeat: true })).toBe(false);
    expect(state().map).toBe(MAP);
    expect(state().canUndo).toBe(false);
    expect(screen.getByRole('menu', { name: '设置颜色' })).toBe(red.closest('[role="menu"]'));
    expect(state().menuTargetId).toBe('a');
  });

  it('leave 折叠子节点 unrun', () => {
    const { state } = setup();
    open('a');
    const collapse = item('折叠子节点');
    expect(fireEvent.keyDown(collapse, { key: ' ', repeat: true })).toBe(false);
    expect(state().map).toBe(MAP);
    expect(screen.getByRole('menu', { name: '节点菜单' })).toBeDefined();
  });

  it.each(['Enter', ' '])('%j does not open the AI 生长 submenu', async (key) => {
    const { state } = setup();
    open('a');
    const grow = item('AI 生长');
    act(() => {
      grow.focus();
    });
    expect(fireEvent.keyDown(grow, { key, repeat: true })).toBe(false);
    // A submenu opened by a key press appears a frame later in jsdom.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(grow.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu', { name: 'AI 生长' })).toBeNull();
    expect(state().map).toBe(MAP);
  });
});

it('collapses with Space once and expands without reordering descendants', () => {
  const { state } = setup();
  const order = ['aa', 'ab', 'aba', 'abb'].map((id) => renderedPosition(id));
  open('a');
  const collapse = item('折叠子节点');
  fireEvent.keyDown(collapse, { key: ' ' });
  fireEvent.keyUp(collapse, { key: ' ' });
  expect(nodeIn(state().map ?? MAP, 'a').collapsed).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('region'));
  open('a');
  fireEvent.click(item('展开子节点'));
  expect(['aa', 'ab', 'aba', 'abb'].map((id) => renderedPosition(id))).toEqual(order);
  expect(state().map).toStrictEqual(MAP);
});

it('dismisses outside without consuming the intended node selection', () => {
  const { state } = setup();
  fireEvent.click(nodeWrapper('a'));
  open('a');
  fireEvent.pointerDown(nodeWrapper('c'));
  fireEvent.click(nodeWrapper('c'));
  expect(state().selectedIds).toEqual(['c']);
  expect(state().map).toBe(MAP);
  expect(state().canUndo).toBe(false);
  expect(screen.queryByRole('menu')).toBeNull();
});

it.each(['replacement', 'hidden', 'removed', 'editing'])(
  'invalidates stale %s ownership before an old action can mutate',
  (reason) => {
    const { state } = setup();
    open('aa');
    const stale = item('删除');
    act(() => {
      if (reason === 'replacement') state().load({ ...MAP, id: 'another' });
      if (reason === 'hidden') state().dispatch({ op: 'update_node', id: 'a', collapsed: true });
      if (reason === 'removed') state().dispatch({ op: 'delete_node', id: 'aa' });
      if (reason === 'editing') state().startEdit('b');
    });
    const before = state().map;
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(stale);
    expect(state().map).toBe(before);
    expect(state().menuTargetId).toBeNull();
  },
);

it('keeps native context menus during title editing and composition', () => {
  const { state } = setup();
  const canvas = screen.getByRole('region');
  fireEvent.compositionStart(canvas);
  expect(fireEvent.contextMenu(nodeWrapper('a'))).toBe(true);
  fireEvent.compositionEnd(canvas);
  fireEvent.doubleClick(nodeWrapper('b'));
  const input = screen.getByLabelText('节点标题');
  expect(fireEvent.contextMenu(input)).toBe(true);
  expect(fireEvent.contextMenu(nodeWrapper('a'))).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(state().map).toBe(MAP);
});

it('closes its owned menu on unmount and leaves no history', () => {
  const { state, unmount } = setup();
  open('a');
  unmount();
  expect(state().menuTargetId).toBeNull();
  expect(state().canUndo).toBe(false);
});

it('keeps pointer events inside the menu from starting canvas gestures', () => {
  const { state } = setup();
  fireEvent.click(nodeWrapper('a'));
  open('a');
  const menu = screen.getByRole('menu');
  fireEvent.pointerDown(menu, { button: 0 });
  fireEvent.mouseDown(menu, { button: 0 });
  fireEvent.keyUp(menu, { key: ' ' });
  expect(fireEvent.contextMenu(menu)).toBe(false);
  expect(state().selectedIds).toEqual(['a']);
  expect(state().map).toBe(MAP);
  expect(screen.getByRole('menu')).toBe(menu);
  fireEvent.keyDown(item('添加子节点'), { key: 'Escape' });
});

it('rejects an old activation against live store changes before React renders', () => {
  const { state } = setup();
  open('a');
  const stale = item('脱离为浮动节点');
  act(() => {
    state().dispatch({ op: 'update_node', id: 'b', text: '更新' });
    const replacement = state().map;
    fireEvent.click(stale);
    expect(state().map).toBe(replacement);
  });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(state().map?.roots.map((root) => root.id)).toEqual(['r', 'f']);
  act(() => {
    state().undo();
  });
  expect(state().canUndo).toBe(false);
});

it('invalidates layout replacement and leaves a newer menu owned by its own target', () => {
  const { state } = setup();
  open('a');
  const stale = item('删除');
  canvasObserverOf(observers()).fire([borderBoxEntry(mindNodeElement('a'), 210.25, 34.5)]);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(state().menuTargetId).toBeNull();
  open('b');
  fireEvent.click(stale);
  expect(state().menuTargetId).toBe('b');
  expect(state().map).toBe(MAP);
  expect(item('删除')).toBeDefined();
});

it('retains native context menus on static canvases and focused text fields', () => {
  const staticView = render(<MindMapCanvas map={MAP} />);
  expect(fireEvent.contextMenu(nodeWrapper('a'))).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
  staticView.unmount();
  const { state } = setup();
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  expect(fireEvent.contextMenu(nodeWrapper('a'))).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(state().map).toBe(MAP);
  input.remove();
});
