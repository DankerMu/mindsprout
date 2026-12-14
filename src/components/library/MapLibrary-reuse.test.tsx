import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { ControlledLibrary, heldResult } from '../../../tests/support/map-library';
import { StorageUnauthorizedError } from '../../contexts/map/domain/errors';
import type { MindMap } from '../../contexts/map/domain/types';
import { SessionNavigationScope } from '../account/session-navigation';
import { MapLibrary } from './MapLibrary';

// Design D14 "Empty-map reuse": 新建导图 reads the listed 新导图 maps newest first, one at a time,
// and opens the first untouched one; otherwise, or on a failed read, it creates as before.

failOnConsoleNoise();

const OLDEST = '2026-11-05T08:00:00.000Z';
const OLDER = '2026-11-05T09:00:00.000Z';
const NEWER = '2026-11-05T10:00:00.000Z';
const NEWEST = '2026-11-05T11:00:00.000Z';

function untouched(id: string, updatedAt: string, title = '新导图'): MindMap {
  return {
    id,
    title,
    createdAt: OLDEST,
    updatedAt,
    roots: [{ id: `${id}-root`, text: '新导图', children: [] }],
  };
}

function withChild(id: string, updatedAt: string): MindMap {
  const map = untouched(id, updatedAt);
  return {
    ...map,
    roots: map.roots.map((root) => ({
      ...root,
      children: [{ id: `${id}-child`, text: '子节点', children: [] }],
    })),
  };
}

async function openLibrary(maps: MindMap[], repository = new ControlledLibrary()) {
  for (const map of maps) await repository.storage.put(map);
  const navigate = vi.fn();
  const view = render(<MapLibrary repository={repository} navigate={navigate} />, {
    wrapper: SessionNavigationScope,
  });
  await screen.findAllByRole('listitem');
  return { repository, navigate, view };
}

async function pressCreate() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '新建导图' }));
    await Promise.resolve();
  });
}

async function expectCreated(repository: ControlledLibrary, navigate: ReturnType<typeof vi.fn>) {
  await waitFor(() => {
    expect(navigate).toHaveBeenCalledTimes(1);
  });
  expect(repository.puts).toHaveLength(1);
  const [created] = repository.puts;
  expect(created?.title).toBe('新导图');
  expect(created?.roots).toEqual([{ id: created?.roots[0]?.id, text: '新导图', children: [] }]);
  expect(navigate.mock.calls).toEqual([[`/maps/${created?.id ?? ''}`]]);
}

async function expectReused(
  repository: ControlledLibrary,
  navigate: ReturnType<typeof vi.fn>,
  id: string,
) {
  await waitFor(() => {
    expect(navigate).toHaveBeenCalledTimes(1);
  });
  expect(navigate.mock.calls).toEqual([[`/maps/${id}`]]);
  expect(repository.puts).toEqual([]);
  expect(repository.deletes).toEqual([]);
}

describe('新建导图 reuses the newest untouched map', () => {
  it('opens the newest untouched map and writes nothing', async () => {
    const newest = untouched('newest', NEWEST);
    const { repository, navigate } = await openLibrary([newest, withChild('older', OLDER)]);
    await pressCreate();
    await expectReused(repository, navigate, 'newest');
    expect(repository.gets).toEqual(['newest']);
    expect(await repository.storage.get('newest')).toStrictEqual(newest);
  });

  it('opens an untouched map below a touched 新导图 after two reads, one at a time', async () => {
    const { repository, navigate } = await openLibrary([
      withChild('touched', NEWEST),
      untouched('below', NEWER),
    ]);
    const first = heldResult<MindMap | undefined>();
    repository.read = (id) => (id === 'touched' ? first.promise : repository.storage.get(id));
    await pressCreate();
    expect(repository.gets).toEqual(['touched']);
    expect(screen.getByRole('button', { name: '新建导图' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '新建导图' }));
    expect(repository.gets).toEqual(['touched']);
    await act(async () => {
      first.resolve(withChild('touched', NEWEST));
      await first.promise;
    });
    await expectReused(repository, navigate, 'below');
    expect(repository.gets).toEqual(['touched', 'below']);
  });

  it('never reads a map with another title', async () => {
    const { repository, navigate } = await openLibrary([
      untouched('renamed', NEWEST, '读书笔记'),
      untouched('other', NEWER, 'Other'),
      untouched('mine', OLDER),
    ]);
    await pressCreate();
    await expectReused(repository, navigate, 'mine');
    expect(repository.gets).toEqual(['mine']);
  });

  it('reads only the newer of two untouched maps', async () => {
    const { repository, navigate } = await openLibrary([
      untouched('older', OLDER),
      untouched('newer', NEWER),
    ]);
    await pressCreate();
    await expectReused(repository, navigate, 'newer');
    expect(repository.gets).toEqual(['newer']);
  });

  it('reuses a map whose only trace is stored chat turns, reading nothing but the map', async () => {
    // The chat turns live behind the separate chat-history port, which MapLibrary is never given;
    // the map record alone decides, so the only repository traffic is list and one get.
    const chatted = untouched('chatted', NEWEST);
    const { repository, navigate } = await openLibrary([chatted]);
    await pressCreate();
    await expectReused(repository, navigate, 'chatted');
    expect(repository.gets).toEqual(['chatted']);
    expect(repository.lists).toBe(1);
    expect(await repository.storage.get('chatted')).toStrictEqual(chatted);
  });
});

describe('新建导图 creates when no listed map is reusable', () => {
  it('reads each 新导图 once and creates when none is untouched', async () => {
    const { repository, navigate } = await openLibrary([
      withChild('a', NEWEST),
      untouched('renamed', NEWER, '读书笔记'),
      withChild('b', OLDER),
    ]);
    await pressCreate();
    await expectCreated(repository, navigate);
    expect(repository.gets).toEqual(['a', 'b']);
  });

  it.each([new Error('read failed'), new StorageUnauthorizedError()])(
    'stops reading after a failed read and creates: %s',
    async (error) => {
      const { repository, navigate } = await openLibrary([
        withChild('failing', NEWEST),
        untouched('below', NEWER),
      ]);
      repository.read = (id) =>
        id === 'failing' ? Promise.reject(error) : repository.storage.get(id);
      await pressCreate();
      await expectCreated(repository, navigate);
      expect(repository.gets).toEqual(['failing']);
    },
  );

  it('treats a map gone since the list as a failed read and creates', async () => {
    const { repository, navigate } = await openLibrary([
      untouched('gone', NEWEST),
      untouched('below', NEWER),
    ]);
    await repository.storage.delete('gone');
    await pressCreate();
    await expectCreated(repository, navigate);
    expect(repository.gets).toEqual(['gone']);
  });

  it('shows the save failure when the create after the reads fails', async () => {
    const { repository, navigate } = await openLibrary([withChild('touched', NEWEST)]);
    const save = heldResult<undefined>();
    repository.beforePut = save.promise;
    await pressCreate();
    await act(async () => {
      save.reject(new Error('write failed'));
      await Promise.resolve();
    });
    expect((await screen.findByRole('alert')).textContent).toBe('保存失败，请重试');
    expect(repository.gets).toEqual(['touched']);
    expect(repository.puts).toHaveLength(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '新建导图' }).hasAttribute('disabled')).toBe(false);
  });
});

describe('a library that ends during a read', () => {
  const endings = ['unmount', 'replace'] as const;
  const outcomes = ['untouched', 'touched', 'reject'] as const;
  it.each(endings.flatMap((ending) => outcomes.map((outcome) => [ending, outcome] as const)))(
    'neither navigates nor creates after the read settles: %s, %s',
    async (ending, outcome) => {
      const { repository, navigate, view } = await openLibrary([
        untouched('pending', NEWEST),
        untouched('below', NEWER),
      ]);
      const read = heldResult<MindMap | undefined>();
      repository.read = () => read.promise;
      await pressCreate();
      expect(repository.gets).toEqual(['pending']);
      const replacement = new ControlledLibrary();
      if (ending === 'unmount') view.unmount();
      else view.rerender(<MapLibrary repository={replacement} navigate={navigate} />);
      await act(async () => {
        if (outcome === 'reject') read.reject(new Error('read failed after leaving'));
        else
          read.resolve(
            outcome === 'untouched' ? untouched('pending', NEWEST) : withChild('pending', NEWEST),
          );
        await read.promise.catch(() => undefined);
      });
      expect(navigate).not.toHaveBeenCalled();
      expect(repository.gets).toEqual(['pending']);
      expect(repository.puts).toEqual([]);
      expect(replacement.gets).toEqual([]);
      expect(replacement.puts).toEqual([]);
      if (ending === 'replace') expect(await screen.findByText('还没有导图')).toBeTruthy();
    },
  );
});
