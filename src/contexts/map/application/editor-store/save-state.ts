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
  // `stored` is the sent map when it is still the stable map, else null. Returns whether the
  // success counted.
  succeeded(seq: number, stored: MindMap | null): boolean;
  // Returns whether the failure counted.
  failed(seq: number): boolean;
  // Whether `map` is the last stored map (identity).
  isStored(map: MindMap): boolean;
  stateOf(map: MindMap | null): SaveState;
}

// "The last save event decides" (Fixture #677, Revision 1): a failure, or a success of a map that
// is no longer stable, counts only when it is newer than every settlement that already counted. A
// success of the stable map counts whatever its sequence number, provided it belongs to the
// current epoch (above the floor the last rebase set; a detached write never is): it clears the
// failure that counted so far and makes the map the last stored map, but never lowers the newest
// settlement, so a newer write that settles later still counts. A rebase raises the floor and the
// newest settlement to the last started write, which makes every earlier write a previous epoch's.
export function createSaveTracker(): SaveTracker {
  let lastStored: MindMap | null = null;
  let failure = false;
  let started = DETACHED_WRITE;
  let floor = DETACHED_WRITE;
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
      floor = started;
      settled = started;
    },

    start() {
      failure = false;
      started += 1;
      return started;
    },

    succeeded(seq, stored) {
      if (stored === null) {
        if (!counts(seq)) return false;
      } else {
        if (seq <= floor) return false;
        lastStored = stored;
        settled = Math.max(settled, seq);
      }
      failure = false;
      return true;
    },

    failed(seq) {
      if (!counts(seq)) return false;
      failure = true;
      return true;
    },

    isStored: (map) => map === lastStored,

    stateOf(map) {
      return saveStateOf({ map, lastStored, failure });
    },
  };
}
