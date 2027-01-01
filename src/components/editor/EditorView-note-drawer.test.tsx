import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import {
  borderBoxEntry,
  canvasObserverOf,
  failOnConsoleNoise,
  installControllableResizeObservers,
  mindNodeElement,
  nodeWrapper,
  reactFlowNodeObserverOf,
  sizedWrapperEntry,
} from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import type { MindMap } from '../../contexts/map/domain/types';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { EditorSession, selectMap, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Task 10.3b (design D13 "The note in its drawer", D7; spec responsive-viewing "Chat and note are
// modal full-width drawers, one at a time" and "The note drawer opens only on request"; fixture
// #702 with Revision 1): below 640 px the note panel is a drawer that opens only from 备注 in the
// overflow menu or from 编辑备注, never by selecting a node; every close commits the typed note
// as one undo step through the note field's blur. jsdom implements no `inert`, so the canvas's
// exclusion is read from the attribute, and its click moves no focus, so a test focuses what the
// browser would. The layout, Tab containment and the hit-tested press outside are
// e2e/note-drawer.spec.ts's.

failOnConsoleNoise();
const observers = installControllableResizeObservers();
afterEach(() => {
  vi.unstubAllGlobals();
});

const MAP: MindMap = {
  ...mapOf(node('r', [node('a'), node('b', [], { note: '保留备注' })])),
  title: '窄屏备注',
};
const TYPED = '第一行';

function setup(narrow = true) {
  const viewport = systemScheme('light', narrow);
  const source = new FakeAiSource();
  const history = new FakeChatHistory();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession
      map={MAP}
      repository={new RecordingRepository()}
      generateSource={source}
      chatHistory={history}
    >
      <EditorView
        header={<Probe />}
        overflowItems={<DropdownMenuItem>模型设置</DropdownMenuItem>}
      />
    </EditorSession>,
  );
  // Measured nodes have positions, which the node context menu needs.
  const measured = ['r', 'a', 'b'];
  canvasObserverOf(observers()).fire(
    measured.map((id) => borderBoxEntry(mindNodeElement(id), 100, 32)),
  );
  reactFlowNodeObserverOf(observers()).fire(measured.map((id) => sizedWrapperEntry(id, 100, 32)));
  return { viewport, source, history, state: () => store.getState() };
}

const banner = () => screen.getByRole('banner');
const more = () => within(banner()).getByRole('button', { name: '更多' });
const noteDrawer = () => screen.getByRole('dialog', { name: '备注' });
const queryNoteDrawer = () => screen.queryByRole('dialog', { name: '备注' });
const chatDrawer = () => screen.queryByRole('dialog', { name: '对话' });
const noteCard = () => screen.queryByRole('complementary', { name: '备注' });
const dockedField = () =>
  within(screen.getByRole('complementary', { name: '备注' })).getByRole<HTMLTextAreaElement>(
    'textbox',
    { name: '节点备注' },
  );
const field = () =>
  within(noteDrawer()).getByRole<HTMLTextAreaElement>('textbox', { name: '节点备注' });
const closeNote = () => within(noteDrawer()).getByRole('button', { name: '关闭备注' });
const region = () => screen.getByRole('region', { name: '思维导图画布' });
const canvasPart = () => region().parentElement;
const noteOf = (state: () => EditorState, id: string) =>
  selectMap(state()).roots[0]?.children.find((child) => child.id === id)?.note;

async function openMenu(): Promise<HTMLElement> {
  fireEvent.click(more());
  return screen.findByRole('menu', { name: '更多' });
}

async function menuGone(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByRole('menu', { name: '更多' })).toBeNull();
  });
}

async function chooseFromMore(name: string): Promise<void> {
  fireEvent.click(within(await openMenu()).getByRole('menuitem', { name }));
  await menuGone();
}

async function expectFocusInField(): Promise<void> {
  await waitFor(() => {
    expect(document.activeElement).toBe(field());
  });
}

function select(state: () => EditorState, id: string): void {
  fireEvent.click(nodeWrapper(id));
  expect(state().selectedIds).toEqual([id]);
}

async function openNote(state: () => EditorState, id = 'a'): Promise<void> {
  select(state, id);
  await chooseFromMore('备注');
  await expectFocusInField();
}

function type(text: string): void {
  fireEvent.change(field(), { target: { value: text } });
}

// The open chat drawer's first history read settles empty, and focus enters its composer.
async function settleChat(history: FakeChatHistory): Promise<void> {
  await act(async () => {
    history.listCall(0).resolve([]);
    await Promise.resolve();
  });
  const composer = within(screen.getByRole('dialog', { name: '对话' })).getByRole('textbox', {
    name: '对话消息',
  });
  await waitFor(() => {
    expect(document.activeElement).toBe(composer);
  });
}

// The four ways a note drawer closes, each as the user takes it.
const CLOSE_PATHS: {
  path: string;
  close: (history: FakeChatHistory) => Promise<void>;
  focusOnCanvas: boolean;
}[] = [
  {
    path: '关闭备注',
    close: () => {
      act(() => {
        closeNote().focus();
      });
      fireEvent.click(closeNote());
      return Promise.resolve();
    },
    focusOnCanvas: true,
  },
  {
    path: 'Escape inside the drawer',
    close: () => {
      fireEvent.keyDown(field(), { key: 'Escape' });
      return Promise.resolve();
    },
    focusOnCanvas: true,
  },
  {
    path: 'a press on the canvas area outside it',
    close: () => {
      const cover = screen.getByTestId('note-drawer-backdrop');
      expect(cover.closest('[inert]')).toBeNull();
      expect(cover.parentElement?.contains(region())).toBe(true);
      fireEvent.click(cover);
      return Promise.resolve();
    },
    focusOnCanvas: true,
  },
  {
    path: '对话 in the overflow menu',
    close: async (history) => {
      await chooseFromMore('对话');
      await settleChat(history);
    },
    focusOnCanvas: false,
  },
];

describe('the note drawer below 640 px opens only on request', () => {
  it('opens no drawer and no note card when a node is selected', () => {
    const { state } = setup();
    select(state, 'b');
    expect(queryNoteDrawer()).toBeNull();
    expect(noteCard()).toBeNull();
    expect(screen.queryByRole('textbox', { name: '节点备注' })).toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
  });

  it('lists 备注 after 对话, enabled only with exactly one node selected', async () => {
    const { state } = setup();
    const entry = async () => within(await openMenu()).getByRole('menuitem', { name: '备注' });
    async function dismiss(item: HTMLElement): Promise<void> {
      fireEvent.keyDown(item, { key: 'Escape' });
      await menuGone();
    }
    const menu = await openMenu();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['对话', '备注', '模型设置', '视图与操作', '导出', '版本']);
    const none = within(menu).getByRole('menuitem', { name: '备注' });
    expect(none.getAttribute('aria-disabled')).toBe('true');
    await dismiss(none);
    select(state, 'a');
    const one = await entry();
    expect(one.hasAttribute('aria-disabled')).toBe(false);
    await dismiss(one);
    fireEvent.click(nodeWrapper('b'), { shiftKey: true });
    expect(state().selectedIds).toEqual(['a', 'b']);
    const disabled = await entry();
    expect(disabled.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(disabled);
    expect(queryNoteDrawer()).toBeNull();
  });

  it('备注 opens the drawer for the selected node with focus in its note field', async () => {
    const { state } = setup();
    await openNote(state, 'b');
    expect(field().value).toBe('保留备注');
    expect(noteCard()).toBeNull();
    expect(within(noteDrawer()).getByRole('heading', { name: '备注' })).not.toBeNull();
    expect(state().selectedIds).toEqual(['b']);
  });

  it('编辑备注 opens the drawer for the right-clicked node with focus in its note field', async () => {
    const { state } = setup();
    select(state, 'a');
    fireEvent.contextMenu(nodeWrapper('b'), { clientX: 130, clientY: 100 });
    fireEvent.click(screen.getByRole('menuitem', { name: '编辑备注' }));
    expect(screen.queryByRole('menu')).toBeNull();
    await expectFocusInField();
    expect(field().value).toBe('保留备注');
    expect(state().selectedIds).toEqual(['b']);
    // Nothing the closed context menu does afterwards takes the focus away.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(document.activeElement).toBe(field());
  });

  it('makes the canvas inert while the drawer, the header and the notice are not', async () => {
    const { state } = setup();
    select(state, 'r');
    fireEvent.keyDown(region(), { key: 'Delete' });
    const notice = screen.getByRole('alert');
    await openNote(state, 'r');
    expect(canvasPart()?.hasAttribute('inert')).toBe(true);
    for (const id of ['r', 'a', 'b']) expect(canvasPart()?.contains(nodeWrapper(id))).toBe(true);
    expect(noteDrawer().closest('[inert]')).toBeNull();
    expect(banner().closest('[inert]')).toBeNull();
    expect(notice.closest('[inert]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(queryNoteDrawer()).not.toBeNull();
  });
});

describe('closing the note drawer', () => {
  it.each(CLOSE_PATHS)(
    'by $path commits the typed note as one undo step and keeps the selection',
    async ({ close, focusOnCanvas }) => {
      const { history, state } = setup();
      await openNote(state);
      type(TYPED);
      expect(noteOf(state, 'a')).toBeUndefined();
      await close(history);
      expect(queryNoteDrawer()).toBeNull();
      expect(noteOf(state, 'a')).toBe(TYPED);
      expect(within(nodeWrapper('a')).getByRole('img', { name: '有备注' })).not.toBeNull();
      expect(state().selectedIds).toEqual(['a']);
      if (focusOnCanvas) {
        expect(document.activeElement).toBe(region());
        expect(canvasPart()?.hasAttribute('inert')).toBe(false);
        expect(chatDrawer()).toBeNull();
      } else {
        expect(chatDrawer()?.contains(document.activeElement)).toBe(true);
        expect(state().chatOpen).toBe(true);
      }
      act(() => {
        state().undo();
      });
      expect(selectMap(state())).toStrictEqual(MAP);
      expect(state().canUndo).toBe(false);
    },
  );

  it.each(CLOSE_PATHS)('by $path commits nothing for an unchanged note', async ({ close }) => {
    const { history, state } = setup();
    await openNote(state, 'b');
    await close(history);
    expect(queryNoteDrawer()).toBeNull();
    expect(selectMap(state())).toStrictEqual(MAP);
    expect(state().canUndo).toBe(false);
    expect(state().selectedIds).toEqual(['b']);
  });

  it('stays open on an Escape pressed in the header row', async () => {
    const { state } = setup();
    await openNote(state);
    more().focus();
    fireEvent.keyDown(more(), { key: 'Escape' });
    expect(queryNoteDrawer()).not.toBeNull();
  });
});

describe('one drawer at a time', () => {
  it('备注 with the chat drawer open closes it and opens the note drawer', async () => {
    const { history, state } = setup();
    select(state, 'b');
    await chooseFromMore('对话');
    await settleChat(history);
    await chooseFromMore('备注');
    expect(state().chatOpen).toBe(false);
    expect(chatDrawer()).toBeNull();
    await expectFocusInField();
    expect(field().value).toBe('保留备注');
  });

  it('备注 with the note drawer open leaves it open with its draft', async () => {
    const { state } = setup();
    await openNote(state);
    type(TYPED);
    await chooseFromMore('备注');
    expect(queryNoteDrawer()).not.toBeNull();
    expect(field().value).toBe(TYPED);
    expect(state().chatOpen).toBe(false);
  });

  it('a chat panel opened by the store closes the note drawer, which does not come back', async () => {
    const { history, state } = setup();
    await openNote(state);
    act(() => {
      state().setChatOpen(true);
    });
    expect(queryNoteDrawer()).toBeNull();
    expect(chatDrawer()).not.toBeNull();
    await act(async () => {
      history.listCall(0).resolve([]);
      await Promise.resolve();
    });
    act(() => {
      state().setChatOpen(false);
    });
    expect(chatDrawer()).toBeNull();
    expect(queryNoteDrawer()).toBeNull();
  });

  it('停止生成 with the note drawer open stops the session and keeps focus inside the drawer', async () => {
    const { source, state } = setup();
    select(state, 'r');
    let done!: Promise<void>;
    act(() => {
      done = state().grow('expand', 'r');
    });
    await chooseFromMore('备注');
    await expectFocusInField();
    expect(field().readOnly).toBe(true);
    const stop = within(banner()).getByRole('button', { name: '停止生成' });
    expect(stop.closest('[inert]')).toBeNull();
    stop.focus();
    fireEvent.click(stop);
    expect(state().generating).toBe(false);
    expect(source.growRun(0).signal.aborted).toBe(true);
    expect(noteDrawer().contains(document.activeElement)).toBe(true);
    await act(async () => {
      source.growRun(0).finish();
      await done;
    });
    expect(queryNoteDrawer()).not.toBeNull();
  });
});

describe('stale note drawer state', () => {
  it('closes and commits nothing when its node is removed, and reselecting opens none', async () => {
    const { state } = setup();
    await openNote(state);
    type(TYPED);
    // The removal lands before the field's blur, as a session's op can.
    act(() => {
      state().dispatch({ op: 'delete_node', id: 'a' });
      field().blur();
    });
    expect(queryNoteDrawer()).toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
    act(() => {
      state().undo();
    });
    expect(selectMap(state())).toStrictEqual(MAP);
    expect(state().canUndo).toBe(false);
    select(state, 'a');
    expect(queryNoteDrawer()).toBeNull();
  });

  it('closes when another node becomes the selection, and nothing reopens it', async () => {
    const { state } = setup();
    await openNote(state);
    act(() => {
      state().select('b');
    });
    expect(queryNoteDrawer()).toBeNull();
    act(() => {
      state().select('a');
    });
    expect(queryNoteDrawer()).toBeNull();
    expect(selectMap(state())).toStrictEqual(MAP);
  });

  it('commits the typed draft when the viewport crosses 640 px, and never reopens', async () => {
    const { state, viewport } = setup();
    await openNote(state);
    type(TYPED);
    viewport.resize(false);
    expect(queryNoteDrawer()).toBeNull();
    expect(noteOf(state, 'a')).toBe(TYPED);
    expect(state().canUndo).toBe(true);
    expect(dockedField().value).toBe(TYPED);
    viewport.resize(true);
    expect(queryNoteDrawer()).toBeNull();
    expect(noteCard()).toBeNull();
    expect(state().selectedIds).toEqual(['a']);
  });
});

describe('the note panel at 640 px and wider', () => {
  it('stays docked on selection, with no drawer and nothing inert', () => {
    const { state } = setup(false);
    select(state, 'b');
    expect(dockedField().value).toBe('保留备注');
    expect(queryNoteDrawer()).toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
  });

  it('备注, present in the hidden overflow menu, focuses the docked note field', async () => {
    const { state } = setup(false);
    select(state, 'b');
    await chooseFromMore('备注');
    expect(queryNoteDrawer()).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(dockedField());
    });
  });
});

describe.each([1280, 390])('Shift+Enter at %i px', (width) => {
  const narrow = width === 390;
  const chord = { key: 'Enter', shiftKey: true };
  function selected() {
    const view = setup(narrow);
    select(view.state, 'b');
    const canvas = region();
    canvas.focus();
    return { ...view, canvas };
  }

  async function openWithKey(canvas: HTMLElement) {
    expect(fireEvent.keyDown(canvas, chord)).toBe(false);
    if (narrow) await expectFocusInField();
    const note = narrow ? field() : dockedField();
    expect(document.activeElement).toBe(note);
    return note;
  }

  function inert({ canvas, state }: ReturnType<typeof selected>) {
    const before = state();
    const focus = document.activeElement;
    expect(fireEvent.keyDown(canvas, chord)).toBe(true);
    expect(document.activeElement).toBe(focus);
    expect(queryNoteDrawer()).toBeNull();
    expect(state().map).toBe(before.map);
    expect(state().selectedIds).toEqual(before.selectedIds);
    expect(state().canUndo).toBe(before.canUndo);
    expect(state().canRedo).toBe(before.canRedo);
  }

  it('focuses a leaf note without an edit, then commits the draft as one undo step', async () => {
    const { canvas, state, source } = selected();
    const before = state();
    const note = await openWithKey(canvas);
    expect(note.value).toBe('保留备注');
    expect(state().map).toBe(before.map);
    expect(state().selectedIds).toEqual(['b']);
    expect(state().editing).toBeNull();
    expect(state().canUndo).toBe(false);
    expect(state().canRedo).toBe(false);
    expect(source.growRuns).toHaveLength(0);
    fireEvent.change(note, { target: { value: '要点' } });
    expect(fireEvent.keyDown(note, chord)).toBe(true);
    expect(document.activeElement).toBe(note);
    expect(note.value).toBe('要点');
    expect(state().map).toBe(before.map);
    if (narrow) fireEvent.click(closeNote());
    else
      act(() => {
        note.blur();
      });
    expect(noteOf(state, 'b')).toBe('要点');
    expect(state().canUndo).toBe(true);
    act(() => {
      state().undo();
    });
    expect(selectMap(state())).toEqual(MAP);
    expect(state().canUndo).toBe(false);
    expect(state().canRedo).toBe(true);
  });

  it('ignores empty and multiple selections and works again on a single parent', async () => {
    const view = selected();
    for (const ids of [[], ['r', 'b']]) {
      act(() => {
        view.state().setSelection(ids);
      });
      inert(view);
    }
    select(view.state, 'r');
    expect((await openWithKey(view.canvas)).value).toBe('');
  });

  it('leaves composition and other modifier combinations alone', async () => {
    const view = selected();
    for (const option of ['altKey', 'ctrlKey', 'metaKey', 'repeat', 'isComposing']) {
      expect(fireEvent.keyDown(view.canvas, { ...chord, [option]: true })).toBe(true);
    }
    expect(fireEvent.keyDown(view.canvas, { ...chord, keyCode: 229 })).toBe(true);
    fireEvent.compositionStart(view.canvas);
    inert(view);
    fireEvent.compositionEnd(view.canvas);
    await openWithKey(view.canvas);
  });

  it('leaves Shift+Enter to the inline title editor', async () => {
    const view = selected();
    act(() => {
      view.state().startEdit('b');
    });
    const title = screen.getByLabelText('节点标题');
    inert(view);
    fireEvent.keyDown(title, chord);
    expect(queryNoteDrawer()).toBeNull();
    expect(document.activeElement).toBe(view.canvas);
    expect(view.state().editing).toBeNull();
    await openWithKey(view.canvas);
  });

  it('stays out of the message input until focus returns to the canvas', async () => {
    const { state, history, canvas, source } = selected();
    act(() => {
      state().setChatOpen(true);
    });
    await act(async () => {
      history.listCall(0).resolve([]);
      await Promise.resolve();
    });
    const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '对话消息' });
    input.focus();
    fireEvent.change(input, { target: { value: TYPED } });
    fireEvent.keyDown(input, chord);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe(TYPED);
    expect(state().chatOpen).toBe(true);
    expect(queryNoteDrawer()).toBeNull();
    expect(selectMap(state())).toEqual(MAP);
    expect(source.chatRuns).toHaveLength(0);
    act(() => {
      state().setChatOpen(false);
    });
    canvas.focus();
    await openWithKey(canvas);
  });

  it('ignores the key under a menu or dialog, including before focus moves', async () => {
    const view = selected();
    fireEvent.contextMenu(nodeWrapper('r'), { clientX: 130, clientY: 100 });
    const collapse = await screen.findByRole('menuitem', { name: '折叠子节点' });
    const editNote = screen.getByRole('menuitem', { name: /^编辑备注$/ });
    expect(within(editNote).getByText('Shift+Enter').getAttribute('aria-hidden')).toBe('true');
    inert(view);
    act(() => {
      collapse.focus();
    });
    fireEvent.keyDown(collapse, chord);
    expect(queryNoteDrawer()).toBeNull();
    expect(document.activeElement).not.toBe(screen.queryByLabelText('节点备注'));
    expect(noteOf(view.state, 'b')).toBe('保留备注');
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    select(view.state, 'r');
    fireEvent.contextMenu(nodeWrapper('r'), { clientX: 130, clientY: 100 });
    fireEvent.click(screen.getByRole('menuitem', { name: '导入文本…' }));
    const cancel = await screen.findByRole('button', { name: '取消' });
    act(() => {
      cancel.focus();
    });
    inert(view);
    fireEvent.click(cancel);
    view.canvas.focus();
    await openWithKey(view.canvas);
  });

  it('does not open a note while a header menu is open', async () => {
    const view = selected();
    const label = narrow ? '更多' : '导出';
    fireEvent.click(screen.getByRole('button', { name: label }));
    const menu = await screen.findByRole('menu', { name: label });
    inert(view);
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    view.canvas.focus();
    await openWithKey(view.canvas);
  });

  it('leaves the topic input alone on an empty canvas', async () => {
    const view = selected();
    act(() => {
      view.state().load(mapOf(node('r')));
    });
    const input = screen.getByRole('textbox', { name: '主题' });
    input.focus();
    fireEvent.keyDown(input, chord);
    expect(document.activeElement).toBe(input);
    expect(view.state().canUndo).toBe(false);
    expect(queryNoteDrawer()).toBeNull();
    act(() => {
      view.state().load(MAP);
      view.state().select('r');
    });
    view.canvas.focus();
    await openWithKey(view.canvas);
  });

  it.each(['ctrlKey', 'metaKey'])(
    'keeps %s+Enter for Grow and stays inert until Grow ends',
    async (modifier) => {
      const view = selected();
      fireEvent.keyDown(view.canvas, { key: 'Enter', [modifier]: true });
      expect(view.source.growRun(0).input).toMatchObject({ action: 'expand', targetId: 'b' });
      expect(view.state().generating).toBe(true);
      expect(document.activeElement).toBe(view.canvas);
      inert(view);
      view.source.growRun(0).finish();
      await waitFor(() => {
        expect(view.state().generating).toBe(false);
      });
      await openWithKey(view.canvas);
    },
  );

  it('keeps Enter alone for sibling creation', async () => {
    const { canvas, state } = selected();
    fireEvent.keyDown(canvas, { key: 'Enter' });
    const id = state().editing?.id;
    if (!id) throw Error('missing new sibling');
    expect(selectMap(state()).roots[0]?.children.map((child) => child.id)).toEqual(['a', 'b', id]);
    canvasObserverOf(observers()).fire([borderBoxEntry(mindNodeElement(id), 100, 32)]);
    reactFlowNodeObserverOf(observers()).fire([sizedWrapperEntry(id, 100, 32)]);
    const title = screen.getByRole('textbox', { name: '节点标题' });
    expect(document.activeElement).toBe(title);
    expect(queryNoteDrawer()).toBeNull();
    fireEvent.keyDown(title, { key: 'Escape' });
    select(state, 'b');
    canvas.focus();
    await openWithKey(canvas);
  });
});

describe('Ctrl/Cmd+/ outside the chat panel', () => {
  const chord = { key: '/', ctrlKey: true };

  it.each([1280, 390])(
    'keeps the note field in control, but works in the header at %i px',
    async (width) => {
      const narrow = width === 390;
      const { state, history } = setup(narrow);
      if (narrow) await openNote(state, 'b');
      else select(state, 'b');
      const input = narrow ? field() : dockedField();
      input.focus();
      expect(fireEvent.keyDown(input, chord)).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe('保留备注');
      expect(state().chatOpen).toBe(false);
      const target = narrow ? more() : within(banner()).getByRole('link');
      target.focus();
      expect(fireEvent.keyDown(target, chord)).toBe(false);
      expect(state().chatOpen).toBe(true);
      expect(queryNoteDrawer()).toBeNull();
      expect(screen.queryByRole('menu')).toBeNull();
      if (narrow) await settleChat(history);
    },
  );

  it('ignores an inline title edit without losing its draft', () => {
    const { state } = setup(false);
    select(state, 'b');
    act(() => {
      state().startEdit('b');
    });
    const title = screen.getByRole<HTMLInputElement>('textbox', { name: '节点标题' });
    fireEvent.change(title, { target: { value: TYPED } });
    fireEvent.keyDown(title, chord);
    expect(document.activeElement).toBe(title);
    expect(title.value).toBe(TYPED);
    expect(state().chatOpen).toBe(false);
    fireEvent.keyDown(title, { key: 'Escape' });
    expect(document.activeElement).toBe(region());
    expect(fireEvent.keyDown(region(), chord)).toBe(false);
    expect(state().chatOpen).toBe(true);
  });

  it('leaves the node menu and the import dialog alone until they close', async () => {
    const { state } = setup(false);
    const canvas = region();
    select(state, 'r');
    fireEvent.contextMenu(nodeWrapper('r'), { clientX: 130, clientY: 100 });
    const item = await screen.findByRole('menuitem', { name: '导入文本…' });
    fireEvent.keyDown(item, chord);
    expect(fireEvent.keyDown(canvas, chord)).toBe(true);
    expect(state().chatOpen).toBe(false);
    fireEvent.click(item);
    const cancel = await screen.findByRole('button', { name: '取消' });
    fireEvent.keyDown(cancel, chord);
    expect(fireEvent.keyDown(canvas, chord)).toBe(true);
    expect(state().chatOpen).toBe(false);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(cancel);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    canvas.focus();
    expect(fireEvent.keyDown(canvas, chord)).toBe(false);
    expect(state().chatOpen).toBe(true);
  });
});
