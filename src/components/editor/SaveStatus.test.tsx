import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import type { EditorState } from '../../contexts/map/application/editor-store/editor-store';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Task 6.3 (design D10, map-persistence "Editor header shows the save status"): the header's
// save-status place, rendered by the real EditorView over a real editor store and a fake
// repository. The view renders the store's save state; 重试 is proven by the writes it starts.

failOnConsoleNoise();
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const RENAME = { op: 'update_node', id: 'a', text: '改名' } as const;

function setup() {
  const repository = new RecordingRepository();
  let store!: StoreApi<EditorState>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession
      map={{ ...mapOf(node('r', [node('a')])), title: '标题A' }}
      repository={repository}
    >
      <Probe />
      <EditorView />
    </EditorSession>,
  );
  return { repository, store: () => store };
}

const header = () => screen.getByRole('banner');
const saveStatus = () => within(header()).getByTestId('save-status');
const retry = () => within(saveStatus()).queryByRole('button', { name: '重试' });

async function elapse(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function clickRetry(): void {
  const button = retry();
  if (button === null) throw new Error('expected 重试');
  fireEvent.click(button);
}

function edit(store: () => StoreApi<EditorState>): void {
  act(() => {
    store().getState().dispatch(RENAME);
  });
}

// Each status is the label alone in its own element, with the token colour of design D10.
function expectStatus(label: string, tone: string): void {
  const element = within(saveStatus()).getByText(label, { exact: true });
  expect(element.textContent).toBe(label);
  expect(element.tagName).not.toBe('BUTTON');
  expect(element.className).toContain(tone);
  expect(header().textContent).toContain(label);
}

function expectHeaderOrder(): void {
  expect([...header().children]).toStrictEqual([
    within(header()).getByRole('link', { name: '返回导图列表' }),
    within(header()).getByTestId('editor-title'),
    saveStatus(),
    within(header()).getByTestId('ai-status'),
    within(header()).getByRole('button', { name: '导出' }),
    within(header()).getByRole('button', { name: '版本' }),
    within(header()).getByRole('button', { name: '视图与操作' }),
    within(header()).getByRole('button', { name: '对话' }),
  ]);
}

describe('SaveStatus in the editor header', () => {
  it('shows 已保存 without 重试 for an opened map, between the title and the AI status', () => {
    setup();
    expectStatus('已保存', 'text-muted-foreground');
    expect(saveStatus().textContent).toBe('已保存');
    expect(retry()).toBeNull();
    expect(saveStatus().getAttribute('aria-live')).toBe('polite');
    expect(saveStatus().getAttribute('role')).toBeNull();
    expectHeaderOrder();
  });

  it('shows 保存中… through the save delay and a held write, then 已保存', async () => {
    const { repository, store } = setup();
    const held = repository.holdNext();
    edit(store);
    expectStatus('保存中…', 'text-muted-foreground');
    expect(retry()).toBeNull();
    expectHeaderOrder();

    await elapse(500);
    expect(repository.puts).toHaveLength(1);
    expect(saveStatus().textContent).toBe('保存中…');

    await act(async () => {
      held.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(saveStatus().textContent).toBe('已保存');
    expect(retry()).toBeNull();
  });

  it('shows 保存失败 with 重试 after a failed write; 重试 writes the pending map once, at once', async () => {
    const { repository, store } = setup();
    repository.rejectNext(new Error('server error'));
    edit(store);
    await elapse(500);
    expect(repository.puts).toHaveLength(1);
    expectStatus('保存失败', 'text-destructive');
    const button = retry();
    expect(button?.textContent).toBe('重试');
    expect(button?.contains(within(saveStatus()).getByText('保存失败'))).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expectHeaderOrder();

    const held = repository.holdNext();
    act(() => {
      clickRetry();
    });
    expect(repository.puts).toHaveLength(2);
    expect(repository.puts[1]?.roots).toStrictEqual(repository.puts[0]?.roots);
    expect(saveStatus().textContent).toBe('保存中…');
    expect(retry()).toBeNull();

    await act(async () => {
      held.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(saveStatus().textContent).toBe('已保存');
    expect(retry()).toBeNull();
    await elapse(10_000);
    expect(repository.puts).toHaveLength(2);
  });

  it('shows 保存失败 with 重试 again when the retry fails, keeping the edit pending', async () => {
    const { repository, store } = setup();
    repository.rejectNext(new Error('first'));
    repository.rejectNext(new Error('second'));
    edit(store);
    await elapse(500);

    await act(async () => {
      clickRetry();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(repository.puts).toHaveLength(2);
    expect(saveStatus().textContent).toBe('保存失败重试');
    expect(retry()).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(store().getState().map?.roots[0]?.children[0]?.text).toBe('改名');
  });
});
