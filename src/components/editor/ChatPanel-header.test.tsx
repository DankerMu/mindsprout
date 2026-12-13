import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { TreeOp } from '../../contexts/map/domain/tree-op';
import { EditorSession } from './EditorSession';
import { EditorView } from './EditorView';

// chat-panel "The 对话 button opens a docked chat panel" (task 8.2, design D7): the panel's header
// with the title 对话 and 关闭对话, which closes the panel as the 对话 toggle does and moves focus
// to the canvas, during a chat session and outside one. jsdom's click moves no focus, so a test
// focuses the clicked control first where the browser would.

failOnConsoleNoise();

const MAP = { ...mapOf(node('r', [node('a')])), title: '对话' };
const ADD_N: TreeOp = {
  op: 'add_children',
  parentId: 'r',
  children: [{ id: 'n', text: '新节点' }],
};

function setup() {
  const source = new FakeAiSource();
  const history = new FakeChatHistory();
  render(
    <EditorSession
      map={MAP}
      repository={new RecordingRepository()}
      generateSource={source}
      chatHistory={history}
    >
      <EditorView />
    </EditorSession>,
  );
  return { source, history };
}

const toggle = () => screen.getByRole('button', { name: '对话' });
const panel = () => screen.getByRole('complementary', { name: '对话' });
const queryPanel = () => screen.queryByRole('complementary', { name: '对话' });
const closeButton = () => within(panel()).getByRole('button', { name: '关闭对话' });
const headerStop = () => screen.queryByRole('button', { name: '停止生成' });
const region = () => screen.getByRole('region', { name: '思维导图画布' });

async function during(step: () => Promise<void> | void): Promise<void> {
  await act(async () => {
    await step();
  });
}

async function openPanel(history: FakeChatHistory): Promise<void> {
  fireEvent.click(toggle());
  await during(() => {
    history.listCall(0).resolve([]);
  });
}

function pressClose(): void {
  const close = closeButton();
  close.focus();
  fireEvent.click(close);
}

describe('the chat panel header', () => {
  it('heads the panel with the title 对话 and 关闭对话, outside the editor banner', async () => {
    const { history } = setup();
    await openPanel(history);
    const row = panel().firstElementChild;
    if (!(row instanceof HTMLElement)) throw new Error('expected a header row');
    expect(row.tagName).toBe('DIV');
    expect(within(row).getByRole('heading', { level: 2, name: '对话' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: '关闭对话' }).dataset.slot).toBe('button');
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(
      within(screen.getByRole('banner')).queryByRole('button', { name: '关闭对话' }),
    ).toBeNull();
  });

  it('closes on 关闭对话 with focus on the canvas, and 对话 opens it again', async () => {
    const { history } = setup();
    await openPanel(history);
    pressClose();
    expect(queryPanel()).toBeNull();
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(region());

    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(closeButton()).toBeTruthy();
    expect(history.lists).toHaveLength(1);
  });

  it('closes on 关闭对话 during a chat session, which keeps running with 停止生成', async () => {
    const { history, source } = setup();
    await openPanel(history);
    fireEvent.change(within(panel()).getByRole('textbox', { name: '对话消息' }), {
      target: { value: '加一个' },
    });
    fireEvent.click(within(panel()).getByRole('button', { name: '发送' }));
    const run = source.chatRun(0);
    await during(() => run.pushEvent({ type: 'text', delta: '好的' }));

    pressClose();
    expect(queryPanel()).toBeNull();
    expect(document.activeElement).toBe(region());
    expect(run.signal.aborted).toBe(false);
    expect(headerStop()).not.toBeNull();
    await during(() => run.push(ADD_N));
    expect(screen.getByText('新节点')).toBeTruthy();
    expect(headerStop()).not.toBeNull();

    await during(() => {
      void run.pushEvent({
        type: 'changes',
        changes: { added: 1, updated: 0, deleted: 0, moved: 0 },
      });
      run.finish();
    });
    expect(headerStop()).toBeNull();
    expect(document.activeElement).toBe(region());
    fireEvent.click(toggle());
    expect(within(panel()).getByRole('list', { name: '对话记录' }).textContent).toBe(
      '加一个好的改动：新增 1，修改 0，删除 0，移动 0',
    );
  });
});
