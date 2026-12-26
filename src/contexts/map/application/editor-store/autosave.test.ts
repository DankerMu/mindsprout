import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mapOf, node, UPDATED_AT } from '../../../../../tests/support/map-domain';
import { RecordingRepository } from '../../../../../tests/support/map-repository-stub';
import { StorageUnauthorizedError } from '../../domain/errors';
import type { MindMap } from '../../domain/types';
import { AUTOSAVE_DELAY_MS, createAutosave } from './autosave';

// The autosave module's own seam (design "Fixture — issue #13"): createAutosave over a recording
// stub MapRepository and vi fake timers. The editor-store wiring (stable map, load, notice) is
// covered through createEditorStore in editor-store-autosave.test.ts.

const START = '2026-11-06T08:00:00.000Z';

function version(text: string): MindMap {
  return mapOf(node('r', [node('a', [], { text })]));
}

function setup() {
  const repository = new RecordingRepository();
  const onUnauthorized = vi.fn<() => void>();
  const onSaved = vi.fn<() => void>();
  const autosave = createAutosave({
    repository,
    now: () => new Date(),
    onUnauthorized,
    onSaved,
  });
  return { repository, onUnauthorized, onSaved, autosave };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(START) });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createAutosave', () => {
  it('is 500 ms', () => {
    expect(AUTOSAVE_DELAY_MS).toBe(500);
  });

  it('writes the last observed map, stamped, 500 ms after the last observation', () => {
    const { repository, autosave } = setup();
    autosave.rebase(version('0'));
    autosave.observe(version('1'));
    vi.advanceTimersByTime(300);
    const last = version('2');
    autosave.observe(last);
    vi.advanceTimersByTime(499);
    expect(repository.puts).toHaveLength(0);

    vi.advanceTimersByTime(1);
    expect(repository.puts).toStrictEqual([{ ...last, updatedAt: '2026-11-06T08:00:00.800Z' }]);
    expect(last.updatedAt).toBe(UPDATED_AT);
  });

  it('ignores an observation of the baseline map itself', () => {
    const { repository, autosave } = setup();
    const baseline = version('0');
    autosave.rebase(baseline);
    autosave.observe(baseline);
    vi.advanceTimersByTime(1000);
    expect(repository.puts).toHaveLength(0);
  });

  it('rebase writes a pending map at once and never writes the new baseline', async () => {
    const { repository, autosave } = setup();
    autosave.rebase(version('0'));
    const edited = version('1');
    autosave.observe(edited);
    autosave.rebase(version('other'));

    expect(repository.puts).toStrictEqual([{ ...edited, updatedAt: START }]);
    await autosave.flush();
    vi.advanceTimersByTime(1000);
    expect(repository.puts).toHaveLength(1);
  });

  it.each(['saved', 'failed'])(
    'on load, detaches a failed retry only if the stable edit was never saved (first attempt %s)',
    async (outcome) => {
      const { repository, autosave } = setup();
      autosave.rebase(version('0'));
      repository.rejectNext(new Error('older save failed'));
      autosave.observe(version('1'));
      const older = autosave.flush();
      const held = repository.holdNext();
      const edit = version('2');
      autosave.observe(edit);
      const current = autosave.flush();
      await expect(older).resolves.toBe('failed');
      const retry = repository.holdNext();
      const retried = autosave.flush();
      if (outcome === 'saved') held.resolve();
      else held.reject(new Error('save failed'));
      await expect(current).resolves.toBe(outcome);
      retry.reject(new Error('retry failed'));
      await expect(retried).resolves.toBe('failed');
      expect(autosave.stateOf(edit)).toBe('failed');

      const next = { ...version('other'), id: 'm2' };
      autosave.rebase(next);
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
      const pending = outcome === 'saved' ? [] : [{ ...edit, updatedAt: START }];
      expect(repository.puts.slice(3)).toStrictEqual(pending);
      expect(autosave.stateOf(next)).toBe('saved');
    },
  );

  it('keeps a generic rejection failed and pending, reported as neither unauthorized nor saved', async () => {
    const { repository, onUnauthorized, onSaved, autosave } = setup();
    autosave.rebase(version('0'));
    repository.rejectNext(new Error('disk I/O'));
    const edited = version('2');
    autosave.observe(edited);
    await autosave.flush();
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(autosave.stateOf(edited)).toBe('failed');

    await autosave.flush();
    expect(repository.puts).toStrictEqual([
      { ...edited, updatedAt: START },
      { ...edited, updatedAt: START },
    ]);
  });

  it('reports success only after a real write resolves', async () => {
    const { repository, onSaved, autosave } = setup();
    const held = repository.holdNext();
    autosave.rebase(version('0'));
    autosave.observe(version('1'));
    const flushed = autosave.flush();
    expect(repository.puts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(onSaved).not.toHaveBeenCalled();

    held.resolve();
    await flushed;
    expect(onSaved).toHaveBeenCalledTimes(1);

    await autosave.flush();
    expect(repository.puts).toHaveLength(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('resolves the outcome of the write it started, saved when nothing was pending', async () => {
    const { repository, autosave } = setup();
    autosave.rebase(version('0'));
    await expect(autosave.flush()).resolves.toBe('saved');
    const outcomes = [];
    for (const error of [new Error('HTTP 500'), new StorageUnauthorizedError('HTTP 401'), null]) {
      if (error !== null) repository.rejectNext(error);
      autosave.observe(version(String(outcomes.length + 1)));
      outcomes.push(await autosave.flush());
    }
    expect(outcomes).toStrictEqual(['failed', 'unauthorized', 'saved']);
    expect(repository.puts).toHaveLength(3);
  });

  it.each([
    ['resolves', 'saved'],
    ['rejects', 'failed'],
  ] as const)('waits for a write in flight that %s, writing nothing', async (end, outcome) => {
    const { repository, autosave } = setup();
    autosave.rebase(version('0'));
    const held = repository.holdNext();
    autosave.observe(version('1'));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    const settled: string[] = [];
    const flushed = autosave.flush().then((result) => settled.push(result));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toStrictEqual([]);

    if (end === 'resolves') held.resolve();
    else held.reject(new Error('dropped connection'));
    await flushed;
    expect(settled).toStrictEqual([outcome]);
    expect(repository.puts).toHaveLength(1);
  });

  it('does not wait for a write of the previous map after a rebase', async () => {
    const { repository, autosave } = setup();
    autosave.rebase(version('0'));
    repository.holdNext();
    autosave.observe(version('1'));
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
    autosave.rebase(version('other'));
    const settled: string[] = [];
    void autosave.flush().then((result) => settled.push(result));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toStrictEqual(['saved']);
  });

  it('leaves a failed write pending only while its map is still the current one', async () => {
    const { repository, autosave } = setup();
    autosave.rebase(version('0'));
    const failing = version('1');
    repository.rejectNext(new Error('first'));
    autosave.observe(failing);
    await autosave.flush();
    await autosave.flush();
    expect(repository.puts.map((map) => map.roots)).toStrictEqual([failing.roots, failing.roots]);

    const held = repository.holdNext();
    const newer = version('2');
    autosave.observe(newer);
    void autosave.flush();
    autosave.observe(version('3'));
    held.reject(new Error('second'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(repository.puts.map((map) => map.roots)).toStrictEqual([
      failing.roots,
      failing.roots,
      newer.roots,
      version('3').roots,
    ]);
  });
});
