import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { FakeChatHistory } from '../../../tests/support/chat-history';
import { FakeAiSource } from '../../../tests/support/generate-source';
import { mapOf, node, sampleMap } from '../../../tests/support/map-domain';
import { RecordingRepository } from '../../../tests/support/map-repository-stub';
import { AUTOSAVE_DELAY_MS } from '../../contexts/map/application/editor-store/autosave';
import {
  createEditorStore,
  type EditorState,
} from '../../contexts/map/application/editor-store/editor-store';
import type { TreeOp } from '../../contexts/map/domain/tree-op';
import type { MindMap } from '../../contexts/map/domain/types';
import { EditorSession, selectMap, useEditorStore, useEditorStoreApi } from './EditorSession';
import { EditorView } from './EditorView';

// Design "Fixture — issue #16": EditorSession through Testing Library with a recording stub
// repository and a probe child that reads and dispatches through useEditorStore. Fake timers keep
// the 500 ms autosave debounce from firing, so every put seen here is a flush.

failOnConsoleNoise();

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// sampleMap(): r ─ p ─ (a, b)          f1 @ (10, 20) ─ fc
const RENAME_A: TreeOp = { op: 'update_node', id: 'a', text: '改名' };
const ADD_Q: TreeOp = { op: 'add_children', parentId: 'r', children: [{ id: 'q', text: 'Q' }] };

// sampleMap's roots after RENAME_A, written out by hand.
const RENAMED_ROOTS = mapOf(
  node('r', [node('p', [node('a', [], { text: '改名' }), node('b')])]),
  node('f1', [node('fc')], { position: { x: 10, y: 20 } }),
).roots;

// Every state the probe child rendered with, read through useEditorStore.
interface Probe {
  states: EditorState[];
}

function latest(probe: Probe): EditorState {
  const state = probe.states.at(-1);
  if (state === undefined) throw new Error('the probe has not rendered');
  return state;
}

function renderSession(map: MindMap = sampleMap()) {
  const repository = new RecordingRepository();
  const probe: Probe = { states: [] };
  function ProbeChild() {
    probe.states.push(useEditorStore((state) => state));
    return null;
  }
  const view = render(
    <EditorSession map={map} repository={repository}>
      <ProbeChild />
    </EditorSession>,
  );
  return { repository, probe, unmount: view.unmount };
}

function dispatchThroughProbe(probe: Probe, op: TreeOp): void {
  act(() => {
    latest(probe).dispatch(op);
  });
}

function firePagehide(): void {
  window.dispatchEvent(new Event('pagehide'));
}

describe('EditorSession', () => {
  it('hands the probe the loaded map', () => {
    const { probe } = renderSession();

    expect(latest(probe).map).toStrictEqual(sampleMap());
  });

  it('writes nothing on open, even after a second', () => {
    const { repository } = renderSession();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(repository.puts).toStrictEqual([]);
  });

  it('puts the edited map synchronously on pagehide', async () => {
    const { repository, probe } = renderSession();
    dispatchThroughProbe(probe, RENAME_A);

    firePagehide();

    expect(repository.puts).toHaveLength(1);
    expect(repository.puts[0]?.roots).toStrictEqual(RENAMED_ROOTS);
    await act(() => vi.advanceTimersByTimeAsync(0));
  });

  it('puts nothing on pagehide when no save is pending', () => {
    const { repository } = renderSession();

    firePagehide();

    expect(repository.puts).toStrictEqual([]);
  });

  it('puts the edited map synchronously on unmount', () => {
    const { repository, probe, unmount } = renderSession();
    dispatchThroughProbe(probe, RENAME_A);

    unmount();

    expect(repository.puts).toHaveLength(1);
    expect(repository.puts[0]?.roots).toStrictEqual(RENAMED_ROOTS);
  });

  it('stops listening for pagehide once unmounted', () => {
    const { repository, probe, unmount } = renderSession();
    dispatchThroughProbe(probe, RENAME_A);
    const captured = latest(probe);
    unmount();
    expect(repository.puts).toHaveLength(1);

    captured.dispatch(ADD_Q);
    firePagehide();

    expect(repository.puts).toHaveLength(1);
  });

  it('gives the store the generate source it is handed', async () => {
    const source = new FakeAiSource();
    const probe: Probe = { states: [] };
    function ProbeChild() {
      probe.states.push(useEditorStore((state) => state));
      return null;
    }
    render(
      <EditorSession
        map={mapOf(node('r'))}
        repository={new RecordingRepository()}
        generateSource={source}
      >
        <ProbeChild />
      </EditorSession>,
    );
    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = latest(probe).generate('主题');
    });

    expect(source.runs.map((run) => run.input)).toStrictEqual([{ topic: '主题', rootId: 'r' }]);
    expect(latest(probe).generating).toBe(true);
    source.run(0).finish();
    await act(() => done);
    expect(latest(probe).generating).toBe(false);
  });

  it('gives the store the chat history it is handed', () => {
    const history = new FakeChatHistory();
    let store!: StoreApi<EditorState>;
    function Probe() {
      store = useEditorStoreApi();
      return null;
    }
    render(
      <EditorSession
        map={{ ...mapOf(node('r')), id: 'held' }}
        repository={new RecordingRepository()}
        chatHistory={history}
      >
        <Probe />
      </EditorSession>,
    );
    act(() => {
      store.getState().setChatOpen(true);
    });

    expect(history.lists.map(({ mapId }) => mapId)).toStrictEqual(['held']);
  });

  it('throws when useEditorStore is used outside the session', () => {
    function Orphan() {
      useEditorStore((state) => state.map);
      return null;
    }

    expect(() => render(<Orphan />)).toThrow('useEditorStore must be used inside');
  });
});

// "Issue #310 Fixture Triage": leaving runs stopGeneration() before flush(). Flushing first would
// write nothing (the open group keeps autosave from observing), and the partial map would wait for
// a later timer, which pagehide never lets run: so the put must be there before any timer advances.
describe('leaving during a generation', () => {
  const GROW: TreeOp = {
    op: 'add_children',
    parentId: 'r',
    children: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
  };
  const PARTIAL_ROOTS = mapOf(
    node('r', [node('a', [], { text: 'A' }), node('b', [], { text: 'B' })], { text: '主题' }),
  ).roots;

  it.each(['unmount', 'pagehide'])(
    'aborts the generation and puts the partial map at once on %s',
    async (leave) => {
      const source = new FakeAiSource();
      const repository = new RecordingRepository();
      let store!: StoreApi<EditorState>;
      function Probe() {
        store = useEditorStoreApi();
        return null;
      }
      const view = render(
        <EditorSession
          map={{ ...mapOf(node('r')), title: '新导图' }}
          repository={repository}
          generateSource={source}
        >
          <Probe />
          <EditorView />
        </EditorSession>,
      );
      fireEvent.change(screen.getByRole('textbox', { name: '主题' }), {
        target: { value: '主题' },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '生成' }));
        await Promise.resolve();
      });
      await act(() => source.run(0).push(GROW));
      expect(repository.puts).toStrictEqual([]);

      if (leave === 'unmount') view.unmount();
      else act(firePagehide);

      expect(store.getState().generating).toBe(false);
      expect(source.run(0).signal.aborted).toBe(true);
      expect(repository.puts).toHaveLength(1);
      expect(repository.puts[0]?.roots).toStrictEqual(PARTIAL_ROOTS);
      expect(repository.puts[0]?.title).toBe('主题');
      act(() => {
        vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
      });
      expect(repository.puts).toHaveLength(1);
      source.run(0).finish();
      await act(() => vi.advanceTimersByTimeAsync(0));
    },
  );
});

describe('leaving during Grow', () => {
  const SAVED_AT = '2026-12-07T00:00:00.000Z';
  const FLUSHED_AT = '2026-12-07T00:00:01.000Z';
  const BEFORE = {
    ...mapOf(
      node('r', [node('a', [node('aa')])], { text: '目标' }),
      node('f', [node('fc')], { position: { x: 10, y: 20 } }),
    ),
    title: '生长导图',
  };
  const FIRST_OP: TreeOp = {
    op: 'add_children',
    parentId: 'r',
    children: [{ id: 'g1', text: '第一枝' }],
  };
  const LATE_OP: TreeOp = {
    op: 'add_children',
    parentId: 'r',
    children: [{ id: 'late', text: '迟到枝' }],
  };
  const PARTIAL = {
    ...mapOf(
      node('r', [node('a', [node('aa')]), node('g1', [], { text: '第一枝' })], {
        text: '目标',
      }),
      node('f', [node('fc')], { position: { x: 10, y: 20 } }),
    ),
    title: '生长导图',
  };

  it.each(['unmount', 'pagehide'])(
    'aborts and flushes exactly the partial map once on %s',
    async (leave) => {
      vi.setSystemTime(SAVED_AT);
      const source = new FakeAiSource();
      const repository = new RecordingRepository();
      let store!: StoreApi<EditorState>;
      function Probe() {
        store = useEditorStoreApi();
        return null;
      }
      const view = render(
        <EditorSession map={BEFORE} repository={repository} generateSource={source}>
          <Probe />
        </EditorSession>,
      );
      let done!: Promise<void>;
      act(() => {
        done = store.getState().grow('expand', 'r');
      });
      const run = source.growRun(0);
      await act(() => run.push(FIRST_OP));
      act(() => {
        vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
      });
      expect(repository.puts).toStrictEqual([]);
      expect(store.getState()).toMatchObject({ generating: true, groupOpen: true });

      if (leave === 'unmount') view.unmount();
      else act(firePagehide);

      expect(run.signal.aborted).toBe(true);
      expect(store.getState()).toMatchObject({
        canUndo: true,
        canRedo: false,
        generating: false,
        groupOpen: false,
        notice: null,
      });
      expect(repository.puts).toStrictEqual([{ ...PARTIAL, updatedAt: FLUSHED_AT }]);

      await act(async () => {
        await run.push(LATE_OP);
        await done;
      });
      expect(selectMap(store.getState())).toStrictEqual(PARTIAL);
      act(() => {
        vi.advanceTimersByTime(AUTOSAVE_DELAY_MS * 2);
      });
      expect(repository.puts).toStrictEqual([{ ...PARTIAL, updatedAt: FLUSHED_AT }]);
    },
  );
});

describe('selectMap', () => {
  it('returns the loaded map', () => {
    const store = createEditorStore();
    store.getState().load(sampleMap());

    expect(selectMap(store.getState())).toStrictEqual(sampleMap());
  });

  it('throws on a store with no map loaded', () => {
    expect(() => selectMap(createEditorStore().getState())).toThrow('no map loaded');
  });
});
