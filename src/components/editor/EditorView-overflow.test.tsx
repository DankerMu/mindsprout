import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemScheme } from '../../../tests/support/system-scheme';
import type { StoreApi } from 'zustand/vanilla';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource, type FakeRun } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Task 10.2 (design D13, spec responsive-viewing "The narrow editor header collapses into an
// overflow menu"): with overflow items, the header carries a 更多 trigger shown below 640 px only,
// and hides 对话 and the session menu's place there; the menu holds 对话 and then the supplied
// items. 停止生成 stays in the row, outside the menu. jsdom evaluates no media query, so the
// breakpoint classes are read here and the layout itself is the e2e's
// (e2e/editor-narrow-header.spec.ts).

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(props: { overflowItems?: ReactNode; headerAlert?: ReactNode } = {}) {
  const source = new FakeAiSource();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return <span data-testid="header-content">会话内容</span>;
  }
  render(
    <EditorSession
      map={{ ...mapOf(node('r', [], { text: '根' })), title: '标题A' }}
      repository={new RecordingRepository()}
      generateSource={source}
    >
      <EditorView header={<Probe />} {...props} />
    </EditorSession>,
  );
  return { source, state: () => store.getState() };
}

const OVERFLOW = { overflowItems: <DropdownMenuItem>模型设置</DropdownMenuItem> };
const header = () => screen.getByRole('banner');
const trigger = () => within(header()).getByRole('button', { name: '更多' });
const chatToggle = () => within(header()).getByRole('button', { name: '对话' });
const chatPanel = () => screen.queryByRole('complementary', { name: '对话' });

async function openMenu(): Promise<HTMLElement> {
  fireEvent.click(trigger());
  return screen.findByRole('menu', { name: '更多' });
}

type Start = (
  state: EditorState,
  source: FakeAiSource,
) => { done: Promise<void>; run: () => FakeRun<unknown> };

const SESSIONS: { kind: string; start: Start }[] = [
  {
    kind: 'Generate',
    start: (state, source) => ({ done: state.generate('主题'), run: () => source.run(0) }),
  },
  {
    kind: 'Grow',
    start: (state, source) => ({ done: state.grow('expand', 'r'), run: () => source.growRun(0) }),
  },
  {
    kind: 'Import',
    start: (state, source) => ({
      done: state.importText('第一段', 'node', 'r'),
      run: () => source.importRun(0),
    }),
  },
  {
    kind: 'Chat',
    start: (state, source) => {
      state.setChatDraft('加一个');
      return { done: state.sendChat(), run: () => source.chatRun(0) };
    },
  },
];

describe('EditorView overflow menu', () => {
  it('has no 更多 trigger and hides nothing without overflow items', () => {
    setup();
    expect(within(header()).queryByRole('button', { name: '更多' })).toBeNull();
    expect(chatToggle().className.split(' ')).not.toContain('max-sm:hidden');
    expect(within(header()).getByTestId('header-content').parentElement).toBe(header());
  });

  it('shows 更多 below 640 px only and hides 对话 and the session menu there', () => {
    setup(OVERFLOW);
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().className.split(' ')).toContain('sm:hidden');
    expect(chatToggle().className.split(' ')).toContain('max-sm:hidden');
    const slot = within(header()).getByTestId('header-content').parentElement;
    expect(slot?.parentElement).toBe(header());
    expect(slot?.className.split(' ')).toEqual([
      'contents',
      '*:gap-2',
      'max-sm:hidden',
      '[&>div>span]:max-w-32',
    ]);
    // The trigger closes the row, after the session menu's place.
    expect(slot?.nextElementSibling).toBe(trigger());
    expect(header().lastElementChild).toBe(trigger());
  });

  it('keeps the back link named 返回导图列表 while its visible text shortens to 返回', () => {
    setup(OVERFLOW);
    const back = within(header()).getByRole('link', { name: '返回导图列表' });
    expect(back.getAttribute('href')).toBe('/');
    expect(back.textContent).toBe('返回导图列表');
    const rest = within(back).getByText('导图列表');
    expect(rest.className.split(' ')).toContain('max-sm:hidden');
  });

  it('lists 对话 and then the supplied items, and 对话 toggles the chat panel', async () => {
    setup(OVERFLOW);
    expect(screen.queryByRole('menu')).toBeNull();
    const menu = await openMenu();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['对话', '备注', '模型设置']);
    expect(header().contains(menu)).toBe(false);
    fireEvent.click(within(menu).getByRole('menuitem', { name: '对话' }));
    expect(chatPanel()).not.toBeNull();
    expect(chatToggle().getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: '对话' }));
    expect(chatPanel()).toBeNull();
    expect(chatToggle().getAttribute('aria-pressed')).toBe('false');
  });

  it.each(SESSIONS)(
    'keeps 停止生成 in the row, outside the closed menu, during a $kind session',
    async ({ start }) => {
      systemScheme('light', true);
      const { source, state } = setup(OVERFLOW);
      let session!: ReturnType<Start>;
      act(() => {
        session = start(state(), source);
      });
      expect(screen.queryByRole('menu')).toBeNull();
      const aiStatus = within(header()).getByTestId('ai-status');
      const stop = within(aiStatus).getByRole('button', { name: '停止生成' });
      expect(aiStatus.className.split(' ')).toEqual(
        expect.arrayContaining(['sm:w-45', 'sm:gap-1', 'max-sm:empty:hidden']),
      );
      expect(within(aiStatus).getByText('AI 正在生成…').className.split(' ')).toContain(
        'max-sm:hidden',
      );
      expect(stop.className.split(' ')).not.toContain('max-sm:hidden');
      const running = within(await openMenu());
      const versions = running.getByRole('menuitem', { name: '版本' });
      expect(versions.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(versions);
      expect(screen.queryByRole('dialog', { name: '版本历史' })).toBeNull();
      const entry = running.getByRole('menuitem', { name: '导出' });
      expect(entry.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(entry);
      expect(screen.queryByRole('menuitem', { name: 'Markdown' })).toBeNull();
      fireEvent.keyDown(entry, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('menu')).toBeNull();
      });
      fireEvent.click(stop);
      expect(state().generating).toBe(false);
      expect(session.run().signal.aborted).toBe(true);
      expect(within(header()).queryByRole('button', { name: '停止生成' })).toBeNull();
      await act(async () => {
        session.run().finish();
        await session.done;
      });
      const idle = within(await openMenu());
      expect(idle.getByRole('menuitem', { name: '版本' }).getAttribute('aria-disabled')).not.toBe(
        'true',
      );
      const enabled = idle.getByRole('menuitem', { name: '导出' });
      expect(enabled.getAttribute('aria-disabled')).not.toBe('true');
      fireEvent.click(enabled);
      expect(await screen.findByRole('menuitem', { name: 'OPML' })).toBeTruthy();
    },
  );

  it('renders the header alert on a line of its own at the end of the header', () => {
    setup({ ...OVERFLOW, headerAlert: <span role="alert">请求失败，请重试</span> });
    const alert = within(header()).getByRole('alert');
    expect(alert.textContent).toBe('请求失败，请重试');
    expect(alert.parentElement?.className).toBe('basis-full');
    expect(header().lastElementChild).toBe(alert.parentElement);
    expect(alert.parentElement?.previousElementSibling).toBe(trigger());
  });
});
