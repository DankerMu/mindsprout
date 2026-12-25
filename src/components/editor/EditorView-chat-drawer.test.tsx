import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise, nodeWrapper } from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { GenerateError } from '../../contexts/map/domain/errors';
import type { TreeOp } from '../../contexts/map/domain/tree-op';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Task 10.3a (design D13 "What a drawer blocks", "Drawer focus and closing"; spec
// responsive-viewing "Chat and note are modal full-width drawers, one at a time"; fixture #701
// Revision 1): below 640 px the chat panel is a non-modal drawer over the canvas area only. jsdom
// implements no `inert`, so the canvas's exclusion is read from the attribute: the wrapper of the
// canvas region and every node carries it, and the drawer, the notice and the header have no inert
// ancestor. Tab containment itself is proved in e2e/chat-drawer.spec.ts. jsdom's click moves no
// focus, so a test focuses the clicked control first where the browser would.

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

const MAP = { ...mapOf(node('r', [node('a'), node('b')])), title: '窄屏对话' };
// A lone root: the topic form shows between the header row and the canvas.
const EMPTY = { ...mapOf(node('r')), title: '新导图' };
const ADD_N: TreeOp = {
  op: 'add_children',
  parentId: 'r',
  children: [{ id: 'n', text: '新节点' }],
};

function setup(narrow = true, map = MAP) {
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
      map={map}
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
  return { viewport, source, history, state: () => store.getState() };
}

const banner = () => screen.getByRole('banner');
const more = () => within(banner()).getByRole('button', { name: '更多' });
const drawer = () => screen.getByRole('dialog', { name: '对话' });
const queryDrawer = () => screen.queryByRole('dialog', { name: '对话' });
const docked = () => screen.queryByRole('complementary', { name: '对话' });
const inDrawer = () => within(drawer());
const closeButton = () => inDrawer().getByRole('button', { name: '关闭对话' });
const message = () => inDrawer().getByRole<HTMLTextAreaElement>('textbox', { name: '对话消息' });
const region = () => screen.getByRole('region', { name: '思维导图画布' });
const backdrops = () => screen.queryAllByTestId('chat-drawer-backdrop');
// The backdrop over the part of the canvas area that holds `element`.
function backdropOver(element: HTMLElement): HTMLElement {
  const found = backdrops().find((cover) => cover.parentElement?.contains(element));
  if (found === undefined) throw new Error('no backdrop covers the element');
  return found;
}
const headerStop = () => screen.queryByRole('button', { name: '停止生成' });
const topicForm = () => screen.getByRole('form', { name: '生成导图' });
// The topic form's controls: the 输入方式 radio group, the 主题 text box and 生成.
const topicControls = () => [
  within(topicForm()).getByRole('radiogroup', { name: '输入方式' }),
  within(topicForm()).getByRole('textbox', { name: '主题' }),
  within(topicForm()).getByRole('button', { name: '生成' }),
];
// The element that holds the canvas region and every node: the canvas area's inert part.
const canvasPart = () => region().parentElement;

async function during(step: () => Promise<void> | void): Promise<void> {
  await act(async () => {
    await step();
  });
}

async function chooseFromMore(name: string): Promise<void> {
  fireEvent.click(more());
  const menu = await screen.findByRole('menu', { name: '更多' });
  fireEvent.click(within(menu).getByRole('menuitem', { name }));
  await waitFor(() => {
    expect(screen.queryByRole('menu', { name: '更多' })).toBeNull();
  });
}

async function openDrawer(history: FakeChatHistory, call = 0): Promise<void> {
  await chooseFromMore('对话');
  await during(() => {
    history.listCall(call).resolve([]);
  });
  await waitFor(() => {
    expect(drawer().contains(document.activeElement)).toBe(true);
  });
}

function selectA(state: () => EditorState): void {
  fireEvent.click(nodeWrapper('a'));
  expect(state().selectedIds).toEqual(['a']);
}

function raiseNotice(): void {
  fireEvent.click(nodeWrapper('r'));
  fireEvent.keyDown(region(), { key: 'Delete' });
  expect(screen.getByRole('alert').textContent).toContain('主根不能删除');
}

describe('the chat drawer below 640 px', () => {
  it('opens from 更多 as a drawer named 对话 with focus in its composer, and no docked panel', async () => {
    const { history } = setup();
    await openDrawer(history);
    expect(docked()).toBeNull();
    expect(document.activeElement).toBe(message());
    expect(drawer().querySelector('[role="region"]')).toBeNull();
  });

  it('makes the canvas and every node inert while the header, the notice and the drawer are not', async () => {
    const { history, state } = setup();
    raiseNotice();
    await openDrawer(history);
    const part = canvasPart();
    expect(part?.hasAttribute('inert')).toBe(true);
    for (const id of ['r', 'a', 'b']) expect(part?.contains(nodeWrapper(id))).toBe(true);
    // The root is selected; below 640 px that opens neither the note card nor the note drawer.
    expect(screen.queryByRole('complementary', { name: '备注' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: '备注' })).toBeNull();
    const notice = screen.getByRole('alert');
    expect(part?.contains(notice)).toBe(false);
    expect(notice.closest('[inert]')).toBeNull();
    expect(drawer().closest('[inert]')).toBeNull();
    expect(banner().closest('[inert]')).toBeNull();
    // The notice stays operable above the drawer and leaves it open.
    fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(state().chatOpen).toBe(true);
    expect(queryDrawer()).not.toBeNull();
  });

  it('closes on 关闭对话 with focus on the canvas and the selection unchanged', async () => {
    const { history, state } = setup();
    selectA(state);
    await openDrawer(history);
    closeButton().focus();
    fireEvent.click(closeButton());
    expect(state().chatOpen).toBe(false);
    expect(queryDrawer()).toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(region());
    expect(state().selectedIds).toEqual(['a']);
  });

  it('closes on Escape inside the drawer with focus on the canvas and the selection unchanged', async () => {
    const { history, state } = setup();
    selectA(state);
    await openDrawer(history);
    fireEvent.keyDown(message(), { key: 'Escape' });
    expect(state().chatOpen).toBe(false);
    expect(queryDrawer()).toBeNull();
    expect(document.activeElement).toBe(region());
    expect(state().selectedIds).toEqual(['a']);
  });

  it('stays open on an Escape that ends an IME composition', async () => {
    const { history, state } = setup();
    await openDrawer(history);
    fireEvent.keyDown(message(), { key: 'Escape', keyCode: 229 });
    fireEvent.keyDown(message(), { key: 'Escape', isComposing: true });
    expect(state().chatOpen).toBe(true);
    expect(document.activeElement).toBe(message());
  });

  it('stays open on an Escape pressed in the header row', async () => {
    const { history, state } = setup();
    await openDrawer(history);
    more().focus();
    fireEvent.keyDown(more(), { key: 'Escape' });
    expect(state().chatOpen).toBe(true);
    expect(queryDrawer()).not.toBeNull();
  });

  it('stays open when Escape closes the overflow menu', async () => {
    const { history, state } = setup();
    await openDrawer(history);
    fireEvent.click(more());
    const menu = await screen.findByRole('menu', { name: '更多' });
    const item = within(menu).getByRole('menuitem', { name: '对话' });
    item.focus();
    fireEvent.keyDown(item, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: '更多' })).toBeNull();
    });
    expect(state().chatOpen).toBe(true);
    expect(queryDrawer()).not.toBeNull();
  });

  it('closes on a press on the canvas area outside it, which selects nothing, with focus on the canvas', async () => {
    const { history, state } = setup();
    selectA(state);
    await openDrawer(history);
    expect(backdropOver(region()).closest('[inert]')).toBeNull();
    fireEvent.click(backdropOver(region()));
    expect(state().chatOpen).toBe(false);
    expect(backdrops()).toEqual([]);
    expect(document.activeElement).toBe(region());
    expect(state().selectedIds).toEqual(['a']);
  });

  it('closes when 对话 is chosen in the overflow menu while it is open', async () => {
    const { history, state } = setup();
    await openDrawer(history);
    await chooseFromMore('对话');
    expect(state().chatOpen).toBe(false);
    expect(queryDrawer()).toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
  });

  it('puts focus on 关闭对话 when opened during a session, and 停止生成 stops it with the drawer open', async () => {
    const { history, source, state } = setup();
    let done!: Promise<void>;
    act(() => {
      done = state().importText('第一段', 'node', 'r');
    });
    await openDrawer(history);
    expect(message().disabled).toBe(true);
    expect(document.activeElement).toBe(closeButton());
    const stop = headerStop();
    if (stop === null) throw new Error('expected 停止生成');
    expect(stop.closest('[inert]')).toBeNull();
    stop.focus();
    fireEvent.click(stop);
    expect(state().generating).toBe(false);
    expect(source.importRun(0).signal.aborted).toBe(true);
    expect(headerStop()).toBeNull();
    // The inert canvas takes no focus, so Stop hands it into the drawer, where Escape works.
    expect(document.activeElement).toBe(closeButton());
    await during(async () => {
      source.importRun(0).finish();
      await done;
    });
    expect(state().chatOpen).toBe(true);
    expect(queryDrawer()).not.toBeNull();
  });

  it('moves focus to the composer when a chat session it saw ends with focus inside it', async () => {
    const { history, source } = setup();
    await openDrawer(history);
    fireEvent.change(message(), { target: { value: '加一个' } });
    fireEvent.click(inDrawer().getByRole('button', { name: '发送' }));
    const run = source.chatRun(0);
    await during(() => run.push(ADD_N));
    closeButton().focus();
    await during(() => {
      void run.pushEvent({
        type: 'changes',
        changes: { added: 1, updated: 0, deleted: 0, moved: 0 },
      });
      run.finish();
    });
    expect(headerStop()).toBeNull();
    expect(document.activeElement).toBe(message());
  });

  it('leaves the canvas operable while the drawer is closed', () => {
    const { state } = setup();
    expect(state().chatOpen).toBe(false);
    expect(queryDrawer()).toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
    expect(backdrops()).toEqual([]);
  });

  it('becomes the docked panel when the viewport widens past 640 px while open', async () => {
    const { history, viewport, state } = setup();
    await openDrawer(history);
    viewport.resize(false);
    expect(queryDrawer()).toBeNull();
    expect(docked()).not.toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
    expect(state().chatOpen).toBe(true);
  });
});

describe('the topic form below the header row', () => {
  it('is part of the canvas area, its controls inert while the narrow drawer is open and only then', async () => {
    const { history } = setup(true, EMPTY);
    expect(topicControls().map((control) => control.closest('[inert]'))).toEqual([
      null,
      null,
      null,
    ]);
    await openDrawer(history);
    for (const control of topicControls()) expect(control.closest('[inert]')).not.toBeNull();
    expect(banner().closest('[inert]')).toBeNull();
    closeButton().focus();
    fireEvent.click(closeButton());
    expect(topicControls().map((control) => control.closest('[inert]'))).toEqual([
      null,
      null,
      null,
    ]);
  });

  it('keeps the 粘贴文本 controls inert as well', async () => {
    const { history } = setup(true, EMPTY);
    fireEvent.click(within(topicForm()).getByRole('radio', { name: '粘贴文本' }));
    await openDrawer(history);
    expect(
      within(topicForm()).getByRole('textbox', { name: '粘贴文本' }).closest('[inert]'),
    ).not.toBeNull();
    expect(
      within(topicForm()).getByRole('button', { name: '导入' }).closest('[inert]'),
    ).not.toBeNull();
  });

  it('closes the drawer on a press over it, with focus on the canvas and the topic unchanged', async () => {
    const { history, state } = setup(true, EMPTY);
    fireEvent.change(within(topicForm()).getByRole('textbox', { name: '主题' }), {
      target: { value: '学习 TypeScript' },
    });
    await openDrawer(history);
    const cover = backdropOver(topicForm());
    expect(cover.parentElement?.contains(region())).toBe(false);
    expect(cover.closest('[inert]')).toBeNull();
    fireEvent.click(cover);
    expect(state().chatOpen).toBe(false);
    expect(document.activeElement).toBe(region());
    expect(state().topicDraft).toBe('学习 TypeScript');
    expect(state().generating).toBe(false);
  });

  it('closes the drawer on a press over the AI 未配置 bar that replaces it', async () => {
    const { history, source, state } = setup(true, EMPTY);
    await during(async () => {
      const done = state().generate('主题');
      source.run(0).fail(new GenerateError('ai-unavailable'));
      await done;
    });
    const bar = screen.getByText('AI 未配置');
    const settings = screen.getByRole('link', { name: '去模型设置' });
    expect(settings.closest('[inert]')).toBeNull();
    await openDrawer(history);
    expect(settings.closest('[inert]')).not.toBeNull();
    fireEvent.click(backdropOver(settings));
    expect(state().chatOpen).toBe(false);
    expect(settings.closest('[inert]')).toBeNull();
    await chooseFromMore('对话');
    await waitFor(() => {
      expect(drawer().contains(document.activeElement)).toBe(true);
    });
    fireEvent.click(backdropOver(bar));
    expect(state().chatOpen).toBe(false);
    expect(document.activeElement).toBe(region());
  });

  it('is never inert with the docked panel at 640 px and wider', async () => {
    const { history } = setup(false, EMPTY);
    fireEvent.click(within(banner()).getByRole('button', { name: '对话' }));
    await during(() => {
      history.listCall(0).resolve([]);
    });
    expect(docked()).not.toBeNull();
    expect(topicControls().map((control) => control.closest('[inert]'))).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('the chat panel at 640 px and wider', () => {
  it('docks beside the canvas area as before, which is never inert', async () => {
    const { history } = setup(false);
    fireEvent.click(within(banner()).getByRole('button', { name: '对话' }));
    await during(() => {
      history.listCall(0).resolve([]);
    });
    expect(docked()).not.toBeNull();
    expect(queryDrawer()).toBeNull();
    expect(canvasPart()?.hasAttribute('inert')).toBe(false);
    expect(backdrops()).toEqual([]);
  });
});

describe('Ctrl/Cmd+/ in the editor', () => {
  const chord = { key: '/', ctrlKey: true };
  const link = () => within(banner()).getByRole('link', { name: '返回导图列表' });
  function press(target: HTMLElement, options: KeyboardEventInit = chord) {
    target.focus();
    expect(document.activeElement).toBe(target);
    return fireEvent.keyDown(target, options);
  }

  it.each([
    ['Ctrl', chord],
    ['Cmd', { key: '/', metaKey: true }],
    ['Shift+7 layout', { ...chord, shiftKey: true, code: 'Digit7' }],
  ] as const)('uses the reported character with %s from the canvas and header', (_label, keys) => {
    const { state } = setup(false);
    const toggle = within(banner()).getByRole('button', { name: '对话' });
    for (const target of [region(), link()]) {
      expect(press(target, keys)).toBe(false);
      expect(docked()).not.toBeNull();
      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      expect(press(target, keys)).toBe(false);
      expect(docked()).toBeNull();
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      expect(document.activeElement).toBe(region());
    }
    expect(state().map).toEqual(MAP);
    expect(state().canUndo).toBe(false);
  });

  it('ignores unrelated keys and composition on the canvas', () => {
    const { state } = setup(false);
    const canvas = region();
    for (const keys of [
      { key: '/' },
      { ...chord, altKey: true },
      { ...chord, repeat: true },
      { ...chord, key: '?', code: 'Slash' },
      { ...chord, isComposing: true },
      { ...chord, keyCode: 229 },
    ])
      expect(press(canvas, keys)).toBe(true);
    fireEvent.compositionStart(canvas);
    expect(press(canvas)).toBe(true);
    expect(state().chatOpen).toBe(false);
    fireEvent.compositionEnd(canvas);
    expect(press(canvas)).toBe(false);
    expect(docked()).not.toBeNull();
  });

  it.each([false, true])(
    'leaves the composer in control except for the shortcut (narrow: %s)',
    async (narrow) => {
      const { state, history, source } = setup(narrow);
      expect(press(region())).toBe(false);
      await during(() => {
        history.listCall(0).resolve([]);
      });
      const input = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '对话消息' });
      if (narrow)
        await waitFor(() => {
          expect(document.activeElement).toBe(input);
        });
      fireEvent.change(input, { target: { value: '草稿' } });
      for (const keys of [
        { key: '/' },
        { ...chord, altKey: true },
        { key: 'Enter' },
        { key: 'Enter', shiftKey: true },
        { ...chord, isComposing: true },
        { ...chord, keyCode: 229 },
      ])
        expect(press(input, keys)).toBe(true);
      fireEvent.compositionStart(input);
      expect(press(input)).toBe(true);
      fireEvent.compositionEnd(input);
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe('草稿');
      expect(source.chatRuns).toHaveLength(0);
      expect(press(input, { key: '/', metaKey: true })).toBe(false);
      expect(state().chatOpen).toBe(false);
      expect(document.activeElement).toBe(region());
      expect(press(link())).toBe(false);
      const send = screen.getByRole('button', { name: '发送' });
      expect(press(send)).toBe(false);
      expect(state().chatDraft).toBe('草稿');
      expect(document.activeElement).toBe(region());
    },
  );

  it('ignores both modes of the empty-canvas form', () => {
    const { state } = setup(false, EMPTY);
    for (const name of ['主题', '粘贴文本']) {
      if (name !== '主题') fireEvent.click(screen.getByRole('radio', { name }));
      const input = screen.getByRole('textbox', { name });
      expect(press(input)).toBe(true);
      expect(document.activeElement).toBe(input);
      expect(state().chatOpen).toBe(false);
    }
    expect(press(link())).toBe(false);
    expect(docked()).not.toBeNull();
  });

  it('does not toggle behind the overflow menu and opens without reopening the menu', async () => {
    setup();
    fireEvent.click(more());
    const menu = await screen.findByRole('menu', { name: '更多' });
    fireEvent.keyDown(within(menu).getByRole('menuitem', { name: '对话' }), chord);
    expect(fireEvent.keyDown(more(), chord)).toBe(true);
    expect(queryDrawer()).toBeNull();
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    expect(press(more())).toBe(false);
    expect(drawer()).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it.each(['Chat', 'Grow'])(
    'leaves %s running and applies only its streamed operations',
    async (kind) => {
      const { state, history, source } = setup(false);
      if (kind === 'Chat') {
        fireEvent.click(within(banner()).getByRole('button', { name: '对话' }));
        await during(() => {
          history.listCall(0).resolve([]);
        });
        fireEvent.change(screen.getByLabelText('对话消息'), { target: { value: '加一个' } });
        fireEvent.click(screen.getByRole('button', { name: '发送' }));
      } else {
        await during(() => {
          void state().grow('expand', 'r');
        });
        expect(press(region())).toBe(false);
        expect(docked()).not.toBeNull();
      }
      const run = kind === 'Chat' ? source.chatRun(0) : source.growRun(0);
      expect(press(region())).toBe(false);
      expect(state().chatOpen).toBe(false);
      expect(state().generating).toBe(true);
      expect(headerStop()).not.toBeNull();
      expect(run.signal.aborted).toBe(false);
      expect(state().map).toEqual(MAP);
      expect(state().canUndo).toBe(false);
      await during(() => run.push(ADD_N));
      expect(state().map?.roots[0]?.children.map((child) => child.id)).toEqual(['a', 'b', 'n']);
      expect(press(link())).toBe(false);
      expect(docked()).not.toBeNull();
      expect(press(screen.getByRole('button', { name: '关闭对话' }))).toBe(false);
      expect(headerStop()).not.toBeNull();
      expect(run.signal.aborted).toBe(false);
      await during(() => {
        run.finish();
      });
      expect(headerStop()).toBeNull();
      expect(state().canUndo).toBe(true);
      expect(source.chatRuns.length + source.growRuns.length).toBe(1);
    },
  );
});
