import { describe, expect, it } from 'vitest';
import { currentMap, type Store } from '../../../../../tests/support/editor-store';
import { FakeAiSource, FakeRun } from '../../../../../tests/support/generate-source';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import { GenerateError } from '../../domain/errors';
import type { AiSourceEvent, GenerateInput } from '../../domain/generate-source';
import type { TreeOp } from '../../domain/tree-op';
import './ai-session';
import { createEditorStore } from './editor-store';

// The replacement-session invariant is exercised through createEditorStore over the real History
// and reducer. Only the first source iterator's return() is gated, so reducer rejection has
// unlocked and reverted session one while its generate() promise is still in iterator cleanup.

const DEFAULT_TITLE = '新导图';
const INVALID_OUTPUT = '生成失败：AI 返回的内容无法使用，请重试';
const ROOT_OP: TreeOp = {
  op: 'add_children',
  parentId: 'r',
  children: [{ id: 'p', text: 'P' }],
};
const UNKNOWN_PARENT: TreeOp = {
  op: 'add_children',
  parentId: 'missing',
  children: [{ id: 'z', text: 'Z' }],
};

interface CleanupGate {
  readonly promise: Promise<void>;
  complete(): void;
  fail(error: unknown): void;
}

// ES2022 lacks Promise.withResolvers.
function deferredCleanup(): CleanupGate {
  let complete: () => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const promise = new Promise<void>((resolve, reject) => {
    complete = resolve;
    fail = reject;
  });
  return {
    promise,
    complete: () => {
      complete();
    },
    fail: (error) => {
      fail(error);
    },
  };
}

class DeferredCleanupRun extends FakeRun {
  readonly #cleanup: CleanupGate;

  constructor(input: GenerateInput, signal: AbortSignal, cleanup: CleanupGate) {
    super(input, signal);
    this.#cleanup = cleanup;
  }

  override async *ops(): AsyncGenerator<AiSourceEvent> {
    try {
      yield* super.ops();
    } finally {
      await this.#cleanup.promise;
    }
  }
}

class DeferredCleanupSource extends FakeAiSource {
  readonly cleanup = deferredCleanup();

  override generate(input: GenerateInput, signal: AbortSignal): AsyncIterable<AiSourceEvent> {
    if (this.runs.length > 0) return super.generate(input, signal);
    const run = new DeferredCleanupRun(input, signal, this.cleanup);
    this.runs.push(run);
    return run.ops();
  }
}

function setup(): { store: Store; source: DeferredCleanupSource } {
  const source = new DeferredCleanupSource();
  const store = createEditorStore({ generateSource: source });
  store.getState().load({ ...mapOf(node('r')), title: DEFAULT_TITLE });
  return { store, source };
}

describe('reducer rejection with pending iterator cleanup', () => {
  it.each(['completion', 'failure'] as const)(
    'stale cleanup %s cannot finish the replacement session',
    async (outcome) => {
      const { store, source } = setup();
      const before = currentMap(store);
      const firstDone = store.getState().generate('第一主题');
      const first = source.run(0);
      await first.push(ROOT_OP);
      await first.push(UNKNOWN_PARENT);

      expect(first.abortedAtReturn).toBe(true);
      expect(currentMap(store).roots).toStrictEqual(before.roots);
      expect(currentMap(store).title).toBe(DEFAULT_TITLE);
      expect(store.getState()).toMatchObject({
        canUndo: false,
        generating: false,
        groupOpen: false,
        notice: INVALID_OUTPUT,
      });

      const secondDone = store.getState().generate('第二主题');
      const second = source.run(1);
      await second.push(ROOT_OP);
      const duringSecond = currentMap(store);
      expect(store.getState()).toMatchObject({
        generating: true,
        groupOpen: true,
        notice: null,
      });

      if (outcome === 'completion') source.cleanup.complete();
      else source.cleanup.fail(new GenerateError('network'));
      await firstDone;

      expect(currentMap(store)).toBe(duringSecond);
      expect(second.signal.aborted).toBe(false);
      expect(store.getState()).toMatchObject({
        generating: true,
        groupOpen: true,
        notice: null,
      });

      second.finish();
      await secondDone;
      expect(store.getState()).toMatchObject({
        canUndo: true,
        generating: false,
        groupOpen: false,
        notice: null,
      });

      store.getState().undo();
      expect(currentMap(store).roots).toStrictEqual(before.roots);
      expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true });
    },
  );
});

describe('non-op events in a Generate session', () => {
  it('applies only the ops around text and changes events and ends normally', async () => {
    const source = new FakeAiSource();
    const store = createEditorStore({ generateSource: source });
    store.getState().load({ ...mapOf(node('r')), title: DEFAULT_TITLE });
    const done = store.getState().generate('主题');
    const run = source.run(0);
    const pushed = [
      run.push(ROOT_OP),
      run.pushEvent({ type: 'text', delta: '回复' }),
      run.pushEvent({ type: 'changes', changes: { added: 1, updated: 0, deleted: 0, moved: 0 } }),
      run.push({ op: 'add_children', parentId: 'p', children: [{ id: 'q', text: 'Q' }] }),
    ];
    run.finish();
    await done;

    expect(currentMap(store).roots).toStrictEqual([
      node('r', [node('p', [node('q')])], { text: '主题' }),
    ]);
    expect(run.abortedAtReturn).toBeNull();
    expect(store.getState()).toMatchObject({
      canUndo: true,
      generating: false,
      groupOpen: false,
      notice: null,
    });
    await Promise.all(pushed);
  });
});
