import { describe, expect, it } from 'vitest';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import type { MindMap } from '../../domain/types';
import { createSaveTracker, DETACHED_WRITE, saveStateOf } from './save-state';

// Design D10 and the map-persistence delta "Editor header shows the save status": the pure save
// state and the tracker the autosave feeds ("Fixture #677", Revision 1: only settlements of the
// current epoch that are not older than the newest settled write count).

function version(text: string): MindMap {
  return mapOf(node('r', [node('a', [], { text })]));
}

describe('saveStateOf', () => {
  const stored = version('stored');

  it.each([
    ['the editor map is the last stored map', stored, stored, false, 'saved'],
    ['no map is loaded and nothing was stored', null, null, false, 'saved'],
    ['the editor map differs from the last stored map', version('edit'), stored, false, 'saving'],
    ['a structurally equal map is another object', version('stored'), stored, false, 'saving'],
    ['a failure is current, even on the stored map', stored, stored, true, 'failed'],
    ['a failure is current on a changed map', version('edit'), stored, true, 'failed'],
  ] as const)('%s → %s', (_, map, lastStored, failure, expected) => {
    expect(saveStateOf({ map, lastStored, failure })).toBe(expected);
  });
});

describe('createSaveTracker', () => {
  function rebased(): { tracker: ReturnType<typeof createSaveTracker>; baseline: MindMap } {
    const tracker = createSaveTracker();
    const baseline = version('0');
    tracker.rebase(baseline);
    return { tracker, baseline };
  }

  it('is saved for the baseline and saving for any other map', () => {
    const { tracker, baseline } = rebased();
    expect(tracker.stateOf(baseline)).toBe('saved');
    expect(tracker.stateOf(version('1'))).toBe('saving');
  });

  it('a counted success of the stable map makes it the last stored map', () => {
    const { tracker } = rebased();
    const edit = version('1');
    const seq = tracker.start();
    tracker.succeeded(seq, edit);
    expect(tracker.stateOf(edit)).toBe('saved');
  });

  it('a success of a map that is no longer stable leaves the last stored map', () => {
    const { tracker, baseline } = rebased();
    const seq = tracker.start();
    tracker.succeeded(seq, null);
    expect(tracker.stateOf(baseline)).toBe('saved');
  });

  it('a failure is current until the next write starts', () => {
    const { tracker } = rebased();
    const edit = version('1');
    expect(tracker.failed(tracker.start())).toBe(true);
    expect(tracker.stateOf(edit)).toBe('failed');
    tracker.start();
    expect(tracker.stateOf(edit)).toBe('saving');
  });

  it('a counted success clears a current failure', () => {
    const { tracker } = rebased();
    const edit = version('1');
    const older = tracker.start();
    const newer = tracker.start();
    expect(tracker.failed(older)).toBe(true);
    expect(tracker.stateOf(edit)).toBe('failed');
    tracker.succeeded(newer, edit);
    expect(tracker.stateOf(edit)).toBe('saved');
  });

  it('ignores a failure older than the newest settled write', () => {
    const { tracker } = rebased();
    const edit = version('1');
    const older = tracker.start();
    const newer = tracker.start();
    tracker.succeeded(newer, edit);
    expect(tracker.failed(older)).toBe(false);
    expect(tracker.stateOf(edit)).toBe('saved');
  });

  it('ignores a success older than the newest settled write', () => {
    const { tracker } = rebased();
    const older = tracker.start();
    const newer = tracker.start();
    const latest = version('2');
    tracker.succeeded(newer, latest);
    tracker.succeeded(older, version('1'));
    expect(tracker.stateOf(latest)).toBe('saved');
  });

  it('a rebase starts a new epoch: earlier writes never count and the failure is gone', () => {
    const { tracker } = rebased();
    const inFlight = tracker.start();
    expect(tracker.failed(tracker.start())).toBe(true);
    const next = version('next');
    tracker.rebase(next);
    expect(tracker.stateOf(next)).toBe('saved');

    expect(tracker.failed(inFlight)).toBe(false);
    tracker.succeeded(inFlight, version('1'));
    expect(tracker.stateOf(next)).toBe('saved');
  });

  it('a detached write never counts and its start reaches no tracker', () => {
    const tracker = createSaveTracker();
    expect(tracker.failed(DETACHED_WRITE)).toBe(false);
    tracker.succeeded(DETACHED_WRITE, version('1'));
    expect(tracker.stateOf(null)).toBe('saved');
  });
});
