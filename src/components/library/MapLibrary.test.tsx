import {
  act,
  fireEvent,
  render as renderInDom,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import type { MapSummary } from '../../contexts/map/domain/map-repository';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { httpRepository, MapFetch } from '../../../tests/support/map-fetch';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import type { MindMap } from '../../contexts/map/domain/types';
import { ControlledLibrary, heldResult, memoryLibrary } from '../../../tests/support/map-library';
import { SessionNavigationScope } from '../account/session-navigation';
import { MapLibrary } from './MapLibrary';

failOnConsoleNoise();
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function render(element: ReactElement, reactStrictMode = false) {
  return renderInDom(element, { wrapper: SessionNavigationScope, reactStrictMode });
}

const EARLY = '2026-11-05T10:00:00.000Z';
const LATE = '2026-11-05T11:00:00.000Z';
const START_GUIDE = '输入一个主题，AI 会生成一张导图骨架；也可以从空白导图开始手动编辑。';

async function expectStartGuide() {
  await screen.findByRole('heading', { level: 2, name: '还没有导图' });
  expect(screen.getByText(START_GUIDE).tagName).toBe('P');
  const create = screen.getByRole('button', { name: '新建导图' });
  expect(create.dataset.slot).toBe('button');
  expect(create.className.split(' ')).toEqual(
    expect.arrayContaining(['bg-primary', 'text-primary-foreground']),
  );
  const library = screen.getByRole('region', { name: '导图列表' });
  expect([
    ...library.querySelectorAll('button, [role="button"], a, input, textarea, select'),
  ]).toEqual([create]);
  return create;
}

function stored(id: string, title: string, updatedAt: string): MindMap {
  return {
    id,
    title,
    createdAt: EARLY,
    updatedAt,
    roots: [{ id: `${id}-root`, text: '根', children: [] }],
  };
}

class LibraryWriteRepository extends RecordingRepository {
  override list() {
    return Promise.resolve([{ id: 'existing', title: 'Existing map', updatedAt: EARLY }]);
  }
}

describe('MapLibrary', () => {
  it('offers a single primary action after an empty list arrives', async () => {
    render(<MapLibrary repository={memoryLibrary()} navigate={vi.fn()} />);
    await expectStartGuide();
  });

  it('shows the guide and returns focus to create only after the last map is deleted', async () => {
    const repository = new ControlledLibrary();
    const deletion = heldResult<Awaited<Promise<void>>>();
    repository.beforeDelete = deletion.promise;
    const map = stored('a', 'A', EARLY);
    await repository.put(map);
    render(<MapLibrary repository={repository} navigate={vi.fn()} />);
    const remove = await screen.findByRole('button', { name: '删除 A' });
    expect(screen.queryByText('还没有导图')).toBeNull();
    expect(screen.queryByText(START_GUIDE)).toBeNull();
    expect(screen.getAllByRole('button', { name: '新建导图' })).toHaveLength(1);
    fireEvent.click(remove);
    expect(screen.queryByText(START_GUIDE)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    expect(repository.deletes).toEqual(['a']);
    expect(await repository.get('a')).toStrictEqual(map);
    expect(screen.getByRole('status').textContent).toBe('正在删除…');
    expect(screen.queryByText('还没有导图')).toBeNull();
    expect(screen.queryByText(START_GUIDE)).toBeNull();

    deletion.resolve();
    const create = await expectStartGuide();
    // The heading can render before the effect that moves focus to the guide.
    await waitFor(() => {
      expect(document.activeElement).toBe(create);
    });
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(await repository.list()).toEqual([]);
  });

  it('renders repository recency and id-tie order with titles, semantic times and encoded links', async () => {
    const repository = memoryLibrary();
    await repository.put(stored('A /?#', 'A', EARLY));
    await repository.put(stored('b', 'lowercase tie', LATE));
    await repository.put(stored('B', 'B', LATE));
    render(<MapLibrary repository={repository} navigate={vi.fn()} />);

    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual([
      'B',
      'lowercase tie',
      'A',
    ]);
    expect(rows.map((row) => row.querySelector('time')?.dateTime)).toEqual([LATE, LATE, EARLY]);
    expect(rows.map((row) => row.querySelector('time')?.textContent)).toEqual([
      '2026年11月5日 11:00',
      '2026年11月5日 11:00',
      '2026年11月5日 10:00',
    ]);
    expect(screen.getByRole('link', { name: 'A' }).getAttribute('href')).toBe(
      '/maps/A%20%2F%3F%23',
    );
    expect(screen.queryByText('还没有导图')).toBeNull();
  });

  // Spec map-library "Row time carries its label": 更新于 outside the time element, which keeps
  // only the formatted time as text and the raw updatedAt as its dateTime.
  it('labels each row time 更新于 and keeps the time element machine-readable', async () => {
    const repository = memoryLibrary();
    await repository.put(stored('a', 'A', EARLY));
    render(<MapLibrary repository={repository} navigate={vi.fn()} />);

    const [row] = await screen.findAllByRole('listitem');
    if (row === undefined) throw new Error('missing row');
    expect(within(row).getByText('更新于')).toBeTruthy();
    expect(row.textContent).toContain('更新于 2026年11月5日 10:00');
    const time = row.querySelector('time');
    expect(time?.textContent).toBe('2026年11月5日 10:00');
    expect(time?.dateTime).toBe(EARLY);
    expect(within(row).getByRole('link').textContent).toBe('A');
  });

  it('builds the library controls from the shared layer', async () => {
    const repository = memoryLibrary();
    await repository.put(stored('a', 'A', EARLY));
    render(<MapLibrary repository={repository} navigate={vi.fn()} />);

    const row = (await screen.findAllByRole('listitem'))[0];
    if (row === undefined) throw new Error('missing row');
    const slots = (elements: HTMLElement[]) => elements.map((element) => element.dataset.slot);
    expect(slots(screen.getAllByRole('button'))).toEqual(['button', 'button', 'button']);
    fireEvent.click(within(row).getByRole('button', { name: '重命名 A' }));
    const form = within(screen.getByRole('form', { name: '重命名 A' }));
    const input = form.getByRole('textbox', { name: '标题' });
    expect(input.dataset.slot).toBe('input');
    expect(input.closest('label')?.dataset.slot).toBe('label');
    expect(slots(form.getAllByRole('button'))).toEqual(['button', 'button']);
    fireEvent.click(form.getByRole('button', { name: '取消' }));
    fireEvent.click(within(row).getByRole('button', { name: '删除 A' }));
    const dialog = within(screen.getByRole('dialog', { name: '删除 A' }));
    expect(slots(dialog.getAllByRole('button'))).toEqual(['button', 'button']);
  });

  it('preserves raw timestamp order and row actions alongside an unparseable timestamp', async () => {
    const repository = memoryLibrary();
    const unparseable = '2026-not-a-timestamp';
    await repository.put(stored('valid', 'Valid map', LATE));
    await repository.put(stored('invalid', 'Imported map', unparseable));
    await act(async () => {
      render(<MapLibrary repository={repository} navigate={vi.fn()} />);
      await Promise.resolve();
    });

    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual([
      'Imported map',
      'Valid map',
    ]);
    expect(rows.map((row) => row.querySelector('time')?.dateTime)).toEqual([unparseable, LATE]);
    expect(rows.map((row) => row.querySelector('time')?.textContent)).toEqual([
      unparseable,
      '2026年11月5日 11:00',
    ]);

    fireEvent.click(screen.getByRole('button', { name: '重命名 Valid map' }));
    const form = within(screen.getByRole('form', { name: '重命名 Valid map' }));
    fireEvent.change(form.getByRole('textbox', { name: '标题' }), {
      target: { value: 'Renamed map' },
    });
    await act(async () => {
      fireEvent.click(form.getByRole('button', { name: '保存' }));
      await Promise.resolve();
    });
    expect((await repository.get('valid'))?.title).toBe('Renamed map');

    fireEvent.click(screen.getByRole('button', { name: '删除 Imported map' }));
    const dialog = within(screen.getByRole('dialog', { name: '删除 Imported map' }));
    await act(async () => {
      fireEvent.click(dialog.getByRole('button', { name: '确认删除' }));
      await Promise.resolve();
    });
    expect(await repository.get('invalid')).toBeUndefined();
    expect(screen.queryByRole('link', { name: 'Imported map' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Renamed map' }).getAttribute('href')).toBe(
      '/maps/valid',
    );
  });

  it('renames a stored map without changing its tree and moves it before its unchanged peer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-06T12:34:56.789Z'));
    const repository = memoryLibrary();
    const original: MindMap = {
      ...stored('a', 'A', EARLY),
      roots: [
        {
          id: 'a-root',
          text: '独立的根标题',
          note: '保留备注',
          color: 'blue',
          collapsed: true,
          children: [{ id: 'a-child', text: '子节点', children: [] }],
        },
        {
          id: 'a-floating',
          text: '浮动主题',
          position: { x: 200, y: -50 },
          children: [],
        },
      ],
    };
    const peer = stored('b', 'B', LATE);
    await repository.put(original);
    await repository.put(peer);
    const navigate = vi.fn();
    render(<MapLibrary repository={repository} navigate={navigate} />);
    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual(['B', 'A']);

    fireEvent.click(screen.getByRole('button', { name: '重命名 A' }));
    fireEvent.change(screen.getByRole('textbox', { name: '标题' }), {
      target: { value: '读书笔记' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
      await Promise.resolve();
    });
    expect(await screen.findByRole('link', { name: '读书笔记' })).toBeTruthy();
    expect(await repository.get('a')).toStrictEqual({
      id: 'a',
      title: '读书笔记',
      createdAt: EARLY,
      updatedAt: '2026-11-06T12:34:56.789Z',
      roots: original.roots,
    });
    expect(await repository.get('b')).toStrictEqual(peer);
    expect(
      screen.getAllByRole('listitem').map((row) => within(row).getByRole('link').textContent),
    ).toEqual(['读书笔记', 'B']);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('deletes only the confirmed map after cancellation preserves both stored maps', async () => {
    const repository = memoryLibrary();
    const target = stored('a', 'A', EARLY);
    const peer = stored('b', 'B', LATE);
    await repository.put(target);
    await repository.put(peer);
    const navigate = vi.fn();
    render(<MapLibrary repository={repository} navigate={navigate} />);
    await screen.findByRole('link', { name: 'A' });

    fireEvent.click(screen.getByRole('button', { name: '删除 A' }));
    const cancelled = screen.getByRole('dialog', { name: '删除 A' });
    fireEvent.click(within(cancelled).getByRole('button', { name: '取消' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await repository.get('a')).toStrictEqual(target);
    expect(await repository.get('b')).toStrictEqual(peer);
    expect(
      screen.getAllByRole('listitem').map((row) => within(row).getByRole('link').textContent),
    ).toEqual(['B', 'A']);

    fireEvent.click(screen.getByRole('button', { name: '删除 A' }));
    const confirmed = screen.getByRole('dialog', { name: '删除 A' });
    await act(async () => {
      fireEvent.click(within(confirmed).getByRole('button', { name: '确认删除' }));
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('link', { name: 'A' })).toBeNull();
    expect(await repository.get('a')).toBeUndefined();
    expect(await repository.get('b')).toStrictEqual(peer);
    expect(await repository.list()).toStrictEqual([{ id: 'b', title: 'B', updatedAt: LATE }]);
    expect(
      screen.getAllByRole('listitem').map((row) => within(row).getByRole('link').textContent),
    ).toEqual(['B']);
    expect(navigate).not.toHaveBeenCalled();
  });

  // Spec page-states "Lists loading": a pending list is the shared loading presentation.
  it('shows the loading presentation while the list is pending', () => {
    class HeldRepository extends RecordingRepository {
      override list() {
        return heldResult<MapSummary[]>().promise;
      }
    }
    render(<MapLibrary repository={new HeldRepository()} navigate={vi.fn()} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('正在加载导图…');
    expect(status.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps a pending list distinct from empty and reports a failed read', async () => {
    const pending = heldResult<MapSummary[]>();
    class UnreadableRepository extends RecordingRepository {
      override list() {
        return pending.promise;
      }
    }
    render(<MapLibrary repository={new UnreadableRepository()} navigate={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('正在加载导图…');
    expect(screen.queryByText('还没有导图')).toBeNull();
    expect(screen.queryByText(START_GUIDE)).toBeNull();
    await act(async () => {
      pending.reject(new Error('read failed'));
      await Promise.resolve();
    });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('无法读取导图列表');
    expect(screen.getByText('请检查网络后重试。').tagName).toBe('P');
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('还没有导图')).toBeNull();
    expect(screen.queryByText(START_GUIDE)).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each(['resolve', 'reject'] as const)(
    'ignores a discarded list effect that settles late: %s',
    async (outcome) => {
      const stale = heldResult<MapSummary[]>();
      const current = heldResult<MapSummary[]>();
      class HeldRepository extends RecordingRepository {
        calls = 0;
        override list() {
          return this.calls++ === 0 ? stale.promise : current.promise;
        }
      }
      render(<MapLibrary repository={new HeldRepository()} navigate={vi.fn()} />, true);
      await act(async () => {
        current.resolve([{ id: 'live', title: 'Live', updatedAt: LATE }]);
        await current.promise;
      });
      expect(screen.getByRole('link', { name: 'Live' })).toBeTruthy();
      await act(async () => {
        if (outcome === 'resolve') stale.resolve([]);
        else stale.reject(new Error('discarded read'));
        await Promise.resolve();
      });
      expect(screen.getByRole('link', { name: 'Live' })).toBeTruthy();
      expect(screen.queryByText('还没有导图')).toBeNull();
      expect(screen.queryByText('无法读取导图列表')).toBeNull();
    },
  );

  it('shows loading for a changed repository and ignores a superseded pending read', async () => {
    const old = memoryLibrary();
    await old.put(stored('old', 'Old library', EARLY));
    const pending = heldResult<MapSummary[]>();
    class HeldRepository extends RecordingRepository {
      override list() {
        return pending.promise;
      }
    }
    const view = render(<MapLibrary repository={old} navigate={vi.fn()} />);
    expect(await screen.findByRole('link', { name: 'Old library' })).toBeTruthy();
    view.rerender(<MapLibrary repository={new HeldRepository()} navigate={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('正在加载导图…');
    expect(screen.queryByRole('link')).toBeNull();
    view.rerender(<MapLibrary repository={memoryLibrary()} navigate={vi.fn()} />);
    expect(await screen.findByText('还没有导图')).toBeTruthy();
    await act(async () => {
      pending.resolve([{ id: 'stale', title: 'Stale', updatedAt: LATE }]);
      await pending.promise;
    });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('还没有导图')).toBeTruthy();
    view.unmount();
  });

  it('creates after StrictMode setup with independent ids and one timestamp before opening it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-06T12:34:56.789Z'));
    const repository = memoryLibrary();
    const navigate = vi.fn();
    render(<MapLibrary repository={repository} navigate={navigate} />, true);
    await screen.findByText('还没有导图');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '新建导图' }));
      await Promise.resolve();
    });
    const summaries = await repository.list();
    expect(summaries).toHaveLength(1);
    const id = summaries[0]?.id ?? '';
    const saved = await repository.get(id);
    const rootId = saved?.roots[0]?.id ?? '';
    expect(saved).toStrictEqual({
      id,
      title: '新导图',
      createdAt: '2026-11-06T12:34:56.789Z',
      updatedAt: '2026-11-06T12:34:56.789Z',
      roots: [{ id: rootId, text: '新导图', children: [] }],
    });
    expect(saved?.roots[0]?.id).not.toBe(id);
    expect(navigate.mock.calls).toEqual([[`/maps/${id}`]]);
  });

  it('allows only one pending create and navigates once only after put resolves', async () => {
    const repository = new LibraryWriteRepository();
    const held = repository.holdNext();
    const navigate = vi.fn();
    render(<MapLibrary repository={repository} navigate={navigate} />);
    const button = await screen.findByRole('button', { name: '新建导图' });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(repository.puts).toHaveLength(1);
    expect(navigate).not.toHaveBeenCalled();
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(repository.puts).toHaveLength(1);
    await act(async () => {
      held.resolve();
      await Promise.resolve();
    });
    expect(navigate.mock.calls).toEqual([[`/maps/${repository.puts[0]?.id ?? ''}`]]);
    fireEvent.click(button);
    expect(repository.puts).toHaveLength(1);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it.each(['resolve', 'reject'] as const)(
    'leaves an unmounted library alone when its pending save settles: %s',
    async (outcome) => {
      const saved = memoryLibrary();
      class PersistingRepository extends LibraryWriteRepository {
        override async put(map: MindMap) {
          await super.put(map);
          await saved.put(map);
        }
      }
      const repository = new PersistingRepository();
      const held = repository.holdNext();
      const navigate = vi.fn();
      const view = render(<MapLibrary repository={repository} navigate={navigate} />);
      fireEvent.click(await screen.findByRole('button', { name: '新建导图' }));
      expect(screen.getByRole('link', { name: 'Existing map' }).getAttribute('href')).toBe(
        '/maps/existing',
      );
      expect(repository.puts).toHaveLength(1);
      view.unmount();
      await act(async () => {
        if (outcome === 'resolve') held.resolve();
        else held.reject(new Error('save failed after leaving'));
        await Promise.resolve();
      });
      expect(navigate).not.toHaveBeenCalled();
      expect(repository.puts).toHaveLength(1);
      expect(view.container.innerHTML).toBe('');
      expect(screen.queryByRole('alert')).toBeNull();
      const summaries = await saved.list();
      expect(summaries).toHaveLength(outcome === 'resolve' ? 1 : 0);
      if (outcome === 'resolve') {
        expect(await saved.get(repository.puts[0]?.id ?? '')).toStrictEqual(repository.puts[0]);
        render(<MapLibrary repository={saved} navigate={navigate} />);
        expect((await screen.findByRole('link', { name: '新导图' })).getAttribute('href')).toBe(
          `/maps/${repository.puts[0]?.id ?? ''}`,
        );
        expect(navigate).not.toHaveBeenCalled();
      }
    },
  );

  it.each(['resolve', 'reject'] as const)(
    'creates in the current repository without a superseded save interfering: %s',
    async (outcome) => {
      const old = new LibraryWriteRepository();
      const stale = old.holdNext();
      const current = new LibraryWriteRepository();
      const pending = current.holdNext();
      const navigate = vi.fn();
      const view = render(<MapLibrary repository={old} navigate={navigate} />, true);
      fireEvent.click(await screen.findByRole('button', { name: '新建导图' }));
      expect(old.puts).toHaveLength(1);
      view.rerender(<MapLibrary repository={current} navigate={navigate} />);
      const button = await screen.findByRole('button', { name: '新建导图' });
      fireEvent.click(button);
      expect(current.puts).toHaveLength(1);
      await act(async () => {
        if (outcome === 'resolve') stale.resolve();
        else stale.reject(new Error('superseded save failed'));
        await Promise.resolve();
      });
      expect(navigate).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).toBeNull();
      expect((button as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(button);
      expect(current.puts).toHaveLength(1);
      await act(async () => {
        pending.resolve();
        await Promise.resolve();
      });
      expect(navigate.mock.calls).toEqual([[`/maps/${current.puts[0]?.id ?? ''}`]]);
      fireEvent.click(button);
      expect(current.puts).toHaveLength(1);
      expect(old.puts).toHaveLength(1);
      expect(navigate).toHaveBeenCalledTimes(1);
    },
  );

  it('retains the library on save failure and only retries after another explicit activation', async () => {
    const repository = new LibraryWriteRepository();
    const first = repository.holdNext();
    const retry = repository.holdNext();
    const navigate = vi.fn();
    render(<MapLibrary repository={repository} navigate={navigate} />);
    const button = await screen.findByRole('button', { name: '新建导图' });
    fireEvent.click(button);
    await act(async () => {
      first.reject(new Error('write failed'));
      await Promise.resolve();
    });
    expect(screen.getByRole('alert').textContent).toBe('保存失败，请重试');
    expect(screen.getByRole('link', { name: 'Existing map' })).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    expect(repository.puts).toHaveLength(1);
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(repository.puts).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    expect(repository.puts[1]?.id).not.toBe(repository.puts[0]?.id);
    expect(repository.puts[1]?.roots[0]?.id).not.toBe(repository.puts[0]?.roots[0]?.id);
    await act(async () => {
      retry.resolve();
      await Promise.resolve();
    });
    expect(navigate.mock.calls).toEqual([[`/maps/${repository.puts[1]?.id ?? ''}`]]);
  });
});

describe('library load session expiry', () => {
  it('redirects an expired library load to login with only the current pathname', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', {
      pathname: '/',
      search: '?filter=recent',
      hash: '#maps',
      assign,
    });
    const server = new MapFetch();
    server.respondNext(() => new Response(null, { status: 401 }));
    render(<MapLibrary repository={httpRepository(server)} navigate={vi.fn()} />);
    await waitFor(() => {
      expect(assign.mock.calls).toEqual([['/login?next=%2F']]);
    });
    expect(server.requests).toMatchObject([{ input: '/api/maps', init: { method: 'GET' } }]);
    expect(screen.queryByText('无法读取导图列表')).toBeNull();
  });

  it.each(['HTTP 500', 'network failure'])('does not redirect on %s', async (failure) => {
    const assign = vi.fn();
    vi.stubGlobal('location', { pathname: '/', assign });
    const server = new MapFetch();
    server.respondNext(() => {
      if (failure === 'network failure') throw new TypeError('network disconnected');
      return new Response(null, { status: 500 });
    });
    render(<MapLibrary repository={httpRepository(server)} navigate={vi.fn()} />);
    expect((await screen.findByRole('heading', { level: 2 })).textContent).toBe('无法读取导图列表');
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('ignores a discarded library load returning HTTP 401 before the queued current list', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { pathname: '/', assign });
    const server = new MapFetch();
    const discarded = heldResult<Response>();
    server.respondNext(() => discarded.promise);
    const repository = httpRepository(server);
    render(<MapLibrary repository={repository} navigate={vi.fn()} />, true);
    const requestsBeforeRelease = server.requests.length;
    await act(async () => {
      discarded.resolve(new Response(null, { status: 401 }));
      await discarded.promise;
    });
    expect(requestsBeforeRelease).toBe(1);
    expect(await screen.findByText('还没有导图')).toBeTruthy();
    expect(server.requests).toHaveLength(2);
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByText('还没有导图')).toBeTruthy();
    expect(screen.queryByText('无法读取导图列表')).toBeNull();
  });
});

// Spec page-states "Status pages share one layout": 重试 reads the map list again. The first read
// answers HTTP 500; what the second read answers is each case's outcome.
describe('library list retry', () => {
  async function failedLibrary(server: MapFetch) {
    server.respondNext(() => new Response(null, { status: 500 }));
    render(<MapLibrary repository={httpRepository(server)} navigate={vi.fn()} />);
    return screen.findByRole('button', { name: '重试' });
  }
  function listReads(server: MapFetch) {
    return server.requests.filter(
      ({ input, init }) => input === '/api/maps' && init?.method === 'GET',
    );
  }

  it('lists the maps when the retried read succeeds', async () => {
    const server = new MapFetch();
    await httpRepository(server).put(stored('a', 'Readable map', EARLY));
    const retry = await failedLibrary(server);
    fireEvent.click(retry);
    expect(screen.getByRole('status').textContent).toBe('正在加载导图…');
    expect((await screen.findByRole('link', { name: 'Readable map' })).getAttribute('href')).toBe(
      '/maps/a',
    );
    expect(listReads(server)).toHaveLength(2);
    expect(screen.queryByText('无法读取导图列表')).toBeNull();
  });

  it('shows the same failure page after exactly one more read when the retry fails again', async () => {
    const server = new MapFetch();
    const retry = await failedLibrary(server);
    server.respondNext(() => {
      throw new TypeError('network disconnected');
    });
    fireEvent.click(retry);
    const again = await screen.findByRole('button', { name: '重试' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('无法读取导图列表');
    expect(screen.getByText('请检查网络后重试。')).toBeTruthy();
    expect(again).toBeTruthy();
    expect(listReads(server)).toHaveLength(2);
  });

  it('redirects to login when the retry is refused for an expired session', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { pathname: '/', assign });
    const server = new MapFetch();
    const retry = await failedLibrary(server);
    server.respondNext(() => new Response(null, { status: 401 }));
    fireEvent.click(retry);
    await waitFor(() => {
      expect(assign.mock.calls).toEqual([['/login?next=%2F']]);
    });
    expect(listReads(server)).toHaveLength(2);
  });

  it('sends one read for a double click on 重试', async () => {
    const server = new MapFetch();
    const retry = await failedLibrary(server);
    const pending = heldResult<Response>();
    server.respondNext(() => pending.promise);
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('正在加载导图…');
    await act(async () => {
      pending.resolve(Response.json([]));
      await pending.promise;
    });
    expect(await screen.findByText('还没有导图')).toBeTruthy();
    expect(listReads(server)).toHaveLength(2);
  });
});
