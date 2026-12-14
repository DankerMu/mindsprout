import type { MindMap } from '../../domain/types';

// The editor's save state (design D10; map-persistence "Editor header shows the save status"):
// `failed` while a failure is current, else `saving` whenever the editor's map is not the last
// stored map (identity, like the autosave's pending rule), else `saved`. The autosave feeds the
// tracker below; the store reads it in the same set() as every map change and autosave event.

export type SaveState = 'saved' | 'saving' | 'failed';

export function saveStateOf({
  map,
  lastStored,
  failure,
}: {
  readonly map: MindMap | null;
  readonly lastStored: MindMap | null;
  readonly failure: boolean;
}): SaveState {
  if (failure) return 'failed';
  return map === lastStored ? 'saved' : 'saving';
}

// The sequence number of a write that belongs to no tracker: the one a rebase starts for the
// previous map. Tracked writes are numbered from 1, so it never counts.
export const DETACHED_WRITE = 0;

export interface SaveTracker {
  // load: a new epoch whose baseline is stored and has no failure.
  rebase(baseline: MindMap): void;
  // A write starts: the failure is no longer current. Returns the write's sequence number.
  start(): number;
  // `stored` is the sent map when it is still the stable map, else null.
  succeeded(seq: number, stored: MindMap | null): void;
  // Returns whether the failure counted.
  failed(seq: number): boolean;
  stateOf(map: MindMap | null): SaveState;
}

// "The last save event decides" (Fixture #677, Revision 1): a settlement counts only when it is
// newer than every settlement that already counted. A rebase raises that floor to the last started
// write, which makes every earlier write a previous epoch's.
export function createSaveTracker(): SaveTracker {
  let lastStored: MindMap | null = null;
  let failure = false;
  let started = DETACHED_WRITE;
  let settled = DETACHED_WRITE;

  const counts = (seq: number): boolean => {
    if (seq <= settled) return false;
    settled = seq;
    return true;
  };

  return {
    rebase(baseline) {
      lastStored = baseline;
      failure = false;
      settled = started;
    },

    start() {
      failure = false;
      started += 1;
      return started;
    },

    succeeded(seq, stored) {
      if (!counts(seq)) return;
      failure = false;
      if (stored !== null) lastStored = stored;
    },

    failed(seq) {
      if (!counts(seq)) return false;
      failure = true;
      return true;
    },

    stateOf(map) {
      return saveStateOf({ map, lastStored, failure });
    },
  };
}
