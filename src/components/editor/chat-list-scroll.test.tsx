import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { ChatChanges, ChatEntry } from '../../contexts/map/domain/chat-history';
import { EditorSession } from './EditorSession';
import { EditorView } from './EditorView';

// chat-panel "The list follows the newest turn" (task 10.11). jsdom has no layout, so the entry
// list's scrollHeight and clientHeight are stubbed on the prototype before the panel opens;
// scrollTop is jsdom's plain stored value, and a user scroll is an assignment plus a scroll event.

failOnConsoleNoise();

const CLIENT = 200;
let content = 1000;
beforeEach(() => {
  content = 1000;
  Object.defineProperty(HTMLOListElement.prototype, 'scrollHeight', {
    configurable: true,
    get: () => content,
  });
  Object.defineProperty(HTMLOListElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => CLIENT,
  });
});
afterEach(() => {
  Reflect.deleteProperty(HTMLOListElement.prototype, 'scrollHeight');
  Reflect.deleteProperty(HTMLOListElement.prototype, 'clientHeight');
});

const ZERO: ChatChanges = { added: 0, updated: 0, deleted: 0, moved: 0 };
const TURN: ChatEntry = {
  id: 't1',
  kind: 'turn',
  userText: '问一',
  assistantText: '答一',
  status: 'completed',
  changes: ZERO,
  createdAt: '2026-12-01T08:00:00.000Z',
};

function setup() {
  const source = new FakeAiSource();
  const history = new FakeChatHistory();
  render(
    <EditorSession
      map={mapOf(node('r'))}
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
const panel = () => within(screen.getByRole('complementary', { name: '对话' }));
const list = () => panel().getByRole('list', { name: '对话记录' });

async function during(step: () => Promise<void> | void): Promise<void> {
  await act(async () => {
    await step();
  });
}

// A user scroll to `top`, with the scroll event a browser fires.
function scrollTo(top: number): void {
  list().scrollTop = top;
  fireEvent.scroll(list());
}

async function send(text: string): Promise<void> {
  fireEvent.change(panel().getByRole('textbox', { name: '对话消息' }), {
    target: { value: text },
  });
  await during(() => {
    fireEvent.click(panel().getByRole('button', { name: '发送' }));
  });
}

async function delta(source: FakeAiSource, text: string): Promise<void> {
  await during(() => source.chatRun(0).pushEvent({ type: 'text', delta: text }));
}

async function done(source: FakeAiSource): Promise<void> {
  await during(() => {
    void source.chatRun(0).pushEvent({ type: 'changes', changes: ZERO });
    source.chatRun(0).finish();
  });
}

async function openWith(history: FakeChatHistory, entries: ChatEntry[]): Promise<void> {
  fireEvent.click(toggle());
  await during(() => {
    history.listCall(0).resolve(entries);
  });
}

describe('the entry list follows the newest turn', () => {
  it('scrolls to the end when a history read completes, wherever the user had scrolled', async () => {
    const { history } = setup();
    fireEvent.click(toggle());
    scrollTo(0);
    await during(() => {
      history.listCall(0).resolve([TURN]);
    });
    expect(list().scrollTop).toBe(1000);
  });

  it('scrolls to the end when the panel opens again during the visit', async () => {
    const { history } = setup();
    await openWith(history, [TURN]);
    scrollTo(0);
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(list().scrollTop).toBe(1000);
    expect(history.lists).toHaveLength(1);
  });

  it('scrolls to the end on a send after the user scrolled to the first turn, then follows', async () => {
    const { history, source } = setup();
    await openWith(history, [TURN]);
    scrollTo(0);
    content = 1200;
    await send('问二');
    expect(list().scrollTop).toBe(1200);
    content = 1300;
    await delta(source, '答');
    expect(list().scrollTop).toBe(1300);
  });

  it('follows a growing reply and its done while the list is at its end', async () => {
    const { history, source } = setup();
    await openWith(history, [TURN]);
    await send('问二');
    content = 1300;
    await delta(source, '答');
    expect(list().scrollTop).toBe(1300);
    content = 1400;
    await done(source);
    expect(list().scrollTop).toBe(1400);
  });

  it('keeps the position of a user who scrolled up, also after done lists the turn', async () => {
    const { history, source } = setup();
    await openWith(history, [TURN]);
    await send('问二');
    expect(list().scrollTop).toBe(1000);
    scrollTo(300);
    content = 1300;
    await delta(source, '答');
    expect(list().scrollTop).toBe(300);
    content = 1400;
    await done(source);
    expect(list().scrollTop).toBe(300);
  });

  it('keeps the position after a scroll up during the first turn of an empty history', async () => {
    const { history, source } = setup();
    await openWith(history, []);
    await send('问一');
    expect(list().scrollTop).toBe(1000);
    scrollTo(100);
    content = 1100;
    await done(source);
    expect(list().scrollTop).toBe(100);
  });

  it.each([
    [4, 1300],
    [5, 795],
  ])('with %i px left below the visible part, a growing reply ends at %i', async (left, top) => {
    const { history, source } = setup();
    await openWith(history, [TURN]);
    await send('问二');
    expect(list().scrollTop).toBe(1000);
    scrollTo(1000 - CLIENT - left);
    content = 1300;
    await delta(source, '答');
    expect(list().scrollTop).toBe(top);
  });
});
