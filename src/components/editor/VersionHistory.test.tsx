import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node } from '../../../tests/support/map-domain';
import { heldResult } from '../../../tests/support/map-library';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { systemScheme } from '../../../tests/support/system-scheme';
import { StorageUnauthorizedError } from '../../contexts/map/domain/errors';
import type { MapVersions, MapVersionSummary } from '../../contexts/map/domain/map-versions';
import { EditorSession, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

failOnConsoleNoise();
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const rows = [
  { id: '9', createdAt: '2024-01-01T00:30:00.000Z', nodeCount: 12 },
  { id: '8', createdAt: '2024-02-02T01:20:00.000Z', nodeCount: 3 },
];
const empty = '还没有历史版本。保存修改后，系统大约每 10 分钟留一个版本，最多保留 20 个。';

function setup(narrow = false) {
  systemScheme('light', narrow);
  const source = new FakeAiSource();
  const repository = new RecordingRepository();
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
      repository={repository}
      generateSource={source}
      versions={{ list, restore }}
    >
      <Probe />
      <EditorView overflowItems={<span>菜单</span>} />
    </EditorSession>,
  );
  return { store, list, restore, repository, source };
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

it('shows pending then rows in route order, without changing the editor on close', async () => {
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
  const items = await popup.findAllByRole('listitem');
  expect(items.map((el) => el.firstElementChild?.textContent)).toEqual([
    '2024年1月1日 00:30 · 12 个节点',
    '2024年2月2日 01:20 · 3 个节点',
  ]);
  expect(popup.getAllByRole('button').map((el) => el.textContent)).toEqual([
    '恢复',
    '恢复',
    '关闭',
  ]);
  expect(items.map((el) => within(el).getByRole('button').getAttribute('aria-label'))).toEqual([
    '恢复 2024年1月1日 00:30 的版本',
    '恢复 2024年2月2日 01:20 的版本',
  ]);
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

const failure = '恢复失败，请重试';
const older = '恢复 2024年2月2日 01:20 的版本';
const ask = '恢复到 2024年2月2日 01:20 的版本吗？当前内容会先存为一个版本。';
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

async function historyList() {
  const ports = setup();
  ports.list.mockResolvedValue(rows);
  act(() => {
    ports.store.getState().select('r');
  });
  open();
  await screen.findByRole('list');
  return ports;
}

async function choose() {
  fireEvent.click(button(older));
  return screen.findByRole('alertdialog', { name: ask });
}

async function confirmRestore() {
  const prompt = await choose();
  await act(async () => {
    fireEvent.click(within(prompt).getByRole('button', { name: '恢复' }));
    await Promise.resolve();
  });
}

it.each(['取消', 'Escape'])('keeps the list and writes nothing on %s', async (key) => {
  const { repository, restore, list } = await historyList();
  const prompt = await choose();
  expect(
    within(prompt)
      .getAllByRole('button')
      .map((el) => el.textContent),
  ).toEqual(['取消', '恢复']);
  await waitFor(() => {
    expect(prompt.contains(document.activeElement)).toBe(true);
  });
  if (key === 'Escape') fireEvent.keyDown(prompt, { key });
  else fireEvent.click(button(key));
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  expect(document.activeElement).toBe(button(older));
  expect(button(older).disabled).toBe(false);
  expect(list).toHaveBeenCalledOnce();
  expect(repository.puts).toEqual([]);
  expect(restore).not.toHaveBeenCalled();
});

it.each([true, false])(
  'holds the modal through a pending save and restore (success %s)',
  async (ok) => {
    const { repository, restore, source, store, list } = await historyList();
    const saved = repository.holdNext();
    const result = heldResult<ReturnType<typeof mapOf>>();
    restore.mockReturnValueOnce(result.promise);
    act(() => {
      store.getState().dispatch({ op: 'update_node', id: 'r', text: '当前' });
    });
    const before = store.getState();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    const user = userEvent.setup();
    await confirmRestore();
    expect(repository.puts).toHaveLength(1);
    for (const stage of ['flush', 'restore']) {
      const popup = await dialog();
      expect(popup.contains(document.activeElement)).toBe(true);
      const status = within(popup).getByRole('status');
      expect(status.textContent).toBe('正在恢复…');
      expect(
        status.compareDocumentPosition(screen.getByRole('list')) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const controls = within(popup).getAllByRole<HTMLButtonElement>('button');
      expect(controls.map((el) => el.disabled)).toEqual([true, true, true]);
      controls.forEach((el) => fireEvent.click(el));
      for (const key of ['{Tab}', '{Shift>}{Tab}{/Shift}', '{Escape}']) {
        await user.keyboard(key);
        expect(popup.contains(document.activeElement)).toBe(true);
      }
      const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
      if (!overlay) throw Error('missing backdrop');
      await user.click(overlay);
      expect(popup.contains(document.activeElement)).toBe(true);
      for (const mod of ['ctrlKey', 'metaKey']) {
        for (const key of ['Enter', '/']) fireEvent.keyDown(popup, { key, [mod]: true });
      }
      expect(screen.getByRole('dialog')).toBe(popup);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      for (const name of ['导出', '版本', '视图与操作', '对话'])
        expect(screen.queryByRole('button', { name })).toBeNull();
      expect(list).toHaveBeenCalledOnce();
      expect(click).not.toHaveBeenCalled();
      expect(source.growRuns).toEqual([]);
      expect(store.getState()).toMatchObject({
        chatOpen: false,
        generating: false,
        selectedIds: ['r'],
        map: before.map,
      });
      if (stage === 'flush') {
        expect(restore).not.toHaveBeenCalled();
        await act(async () => {
          saved.resolve();
          await Promise.resolve();
        });
      }
    }
    click.mockRestore();
    expect(restore).toHaveBeenCalledExactlyOnceWith('m1', '8');
    await act(async () => {
      if (ok) result.resolve(mapOf(node('r', [], { text: '原文' })));
      else result.reject(new Error('500'));
      await Promise.resolve();
    });
    expect(screen.queryByText('正在恢复…')).toBeNull();
    if (ok) {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByText('已恢复到 2024年2月2日 01:20 的版本')).toBeTruthy();
      expect(store.getState()).toMatchObject({ selectedIds: [], canUndo: false });
    } else {
      expect(screen.getByRole('alert').textContent).toBe(failure);
      expect(button(older).disabled).toBe(false);
      expect((await dialog()).contains(document.activeElement)).toBe(true);
      expect(store.getState()).toMatchObject({
        map: before.map,
        selectedIds: ['r'],
        canUndo: true,
      });
      fireEvent.keyDown(await dialog(), { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
    }
    await waitFor(() => {
      expect(document.activeElement).toBe(button('版本'));
    });
  },
);

it('keeps the restore error until confirmation or close, and never after reopening', async () => {
  const { restore } = await historyList();
  const held = heldResult<undefined>();
  restore.mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(held.promise);
  await confirmRestore();
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(failure);
  expect(
    alert.compareDocumentPosition(screen.getByRole('list')) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const prompt = await choose();
  expect(screen.getByText(failure)).toBe(alert);
  fireEvent.click(within(prompt).getByRole('button', { name: '恢复' }));
  expect(screen.queryByText(failure)).toBeNull();
  await act(async () => {
    held.resolve(undefined);
    await held.promise;
  });
  expect(await screen.findByText(failure)).toBeTruthy();
  await close();
  open();
  await screen.findByRole('list');
  expect(screen.queryByText(failure)).toBeNull();
});

it.each(['flush', 'restore', 'save failure'])(
  'releases the dialog after %s fails',
  async (stage) => {
    const { repository, restore, store } = await historyList();
    const unauthorized = new StorageUnauthorizedError('401');
    if (stage === 'restore') restore.mockRejectedValueOnce(unauthorized);
    else {
      repository.rejectNext(stage === 'flush' ? unauthorized : new Error('offline'));
      act(() => {
        store.getState().dispatch({ op: 'update_node', id: 'r', text: '待保存' });
      });
    }
    const before = store.getState().map;
    await confirmRestore();
    if (stage === 'save failure') {
      await screen.findByText('保存失败');
      expect(button(older).disabled).toBe(false);
      await close();
    } else {
      const link = await screen.findByRole('link', { name: '重新登录' });
      expect(link.getAttribute('href')).toBe('/login?next=%2F');
      expect(screen.getByText('登录已过期，请在新标签页重新登录后继续编辑')).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => {
        expect(document.activeElement).toBe(button('版本'));
      });
    }
    expect(restore).toHaveBeenCalledTimes(stage === 'restore' ? 1 : 0);
    expect(store.getState().map).toBe(before);
    expect(screen.queryByText(failure)).toBeNull();
  },
);

it('keeps a synchronous refusal local when an edit group is still open', async () => {
  const { store, restore } = await historyList();
  act(() => {
    store.getState().beginGroup('edit');
  });
  await confirmRestore();
  expect(await screen.findByText(failure)).toBeTruthy();
  expect(restore).not.toHaveBeenCalled();
  act(() => {
    store.getState().cancelGroup();
  });
  await close();
});
