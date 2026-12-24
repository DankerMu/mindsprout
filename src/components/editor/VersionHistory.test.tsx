import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { mapOf, node } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import { StorageUnauthorizedError } from '../../contexts/map/domain/errors';
import type { MapVersions, MapVersionSummary } from '../../contexts/map/domain/map-versions';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

failOnConsoleNoise();
afterEach(() => {
  vi.unstubAllGlobals();
});

const rows = [
  { id: '9', createdAt: '2024-01-01T00:30:00.000Z', nodeCount: 12 },
  { id: '8', createdAt: '2024-02-02T01:20:00.000Z', nodeCount: 3 },
];
const empty = '还没有历史版本。保存修改后，系统大约每 10 分钟留一个版本，最多保留 20 个。';

function setup(narrow = false) {
  systemScheme('light', narrow);
  const list = vi.fn<MapVersions['list']>().mockResolvedValue([]);
  const restore = vi.fn<MapVersions['restore']>();
  let store!: ReturnType<typeof useEditorStoreApi>;
  function Probe() {
    store = useEditorStoreApi();
    return null;
  }
  render(
    <EditorSession
      map={mapOf(node('r'))}
      repository={new RecordingRepository()}
      versions={{ list, restore }}
    >
      <Probe />
      <EditorView overflowItems={<span>菜单</span>} />
    </EditorSession>,
  );
  return { store, list, restore };
}

function pendingRead() {
  let answer!: (versions: MapVersionSummary[]) => void;
  const promise = new Promise<MapVersionSummary[]>((resolve) => {
    answer = resolve;
  });
  return { answer, promise };
}

const open = () => fireEvent.click(screen.getByRole('button', { name: '版本' }));
const dialog = () => screen.findByRole('dialog', { name: '版本历史' });
async function close() {
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
}

it('shows pending then read-only rows in route order, without changing the editor on close', async () => {
  const { list, restore, store } = setup();
  const before = store.getState();
  const { answer, promise } = pendingRead();
  list.mockReturnValueOnce(promise);
  open();
  const popup = within(await dialog());
  expect(list).toHaveBeenCalledExactlyOnceWith('m1');
  expect(popup.getByRole('status').textContent).toBe('正在读取版本…');
  expect(popup.getByRole('status').dataset.slot).toBe('spinner');
  expect(screen.queryByRole('region', { name: '思维导图画布' })).toBeNull();
  expect(screen.queryByRole('button', { name: '对话' })).toBeNull();
  act(() => {
    answer(rows);
  });
  expect((await popup.findAllByRole('listitem')).map((el) => el.textContent)).toEqual([
    '2024年1月1日 00:30 · 12 个节点',
    '2024年2月2日 01:20 · 3 个节点',
  ]);
  expect(popup.getAllByRole('button').map((el) => el.textContent)).toEqual(['关闭']);
  await close();
  expect(restore).not.toHaveBeenCalled();
  expect(store.getState()).toBe(before);
  open();
  expect(await screen.findByText(empty)).toBeTruthy();
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(list).toHaveBeenCalledTimes(2);
});

it('does not let the previous opening replace a newer list', async () => {
  const { list } = setup();
  const { answer, promise } = pendingRead();
  list.mockReturnValueOnce(promise);
  open();
  await dialog();
  await close();
  open();
  await screen.findByText(empty);
  await act(async () => {
    answer(rows);
    await promise;
  });
  expect(screen.getByText(empty)).toBeTruthy();
});

it.each([new StorageUnauthorizedError('401'), new Error('offline')])(
  'keeps a list failure local and retries after %s',
  async (error) => {
    const { list, store } = setup();
    list.mockRejectedValueOnce(error).mockResolvedValueOnce(rows);
    open();
    const popup = within(await dialog());
    expect(await popup.findByText('读取版本失败')).toBeTruthy();
    expect(store.getState().notice).toBeNull();
    fireEvent.click(popup.getByRole('button', { name: '重试' }));
    expect(await popup.findAllByRole('listitem')).toHaveLength(2);
    expect(list).toHaveBeenCalledTimes(2);
    expect(popup.queryByText('读取版本失败')).toBeNull();
  },
);

it('opens from 更多 on a narrow screen, closes on Escape and returns focus', async () => {
  setup(true);
  expect(screen.queryByRole('button', { name: '版本' })).toBeNull();
  const more = screen.getByRole('button', { name: '更多' });
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole('menuitem', { name: '版本' }));
  const popup = await dialog();
  expect(await within(popup).findByText(empty)).toBeTruthy();
  fireEvent.keyDown(popup, { key: 'Escape' });
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  await waitFor(() => {
    expect(document.activeElement).toBe(more);
  });
});
