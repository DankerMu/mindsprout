import { StorageUnauthorizedError } from '../../domain/errors';
import type { MapRepository } from '../../domain/map-repository';
import type { MindMap } from '../../domain/types';
import { createSaveTracker, DETACHED_WRITE, type SaveState } from './save-state';

// Debounced map writes for the editor store (design D7, "Fixture — issue #13"). The store feeds
// it only stable maps (observed outside an open History group) and each load's baseline; this
// module decides when to put and classifies failures. It never touches store state itself.

// Spec "Autosave after every change": a map is persisted within 500 ms of the last change.
export const AUTOSAVE_DELAY_MS = 500;

// How the write a flush waited for ended; `saved` also when there was none to wait for.
export type FlushOutcome = 'saved' | 'failed' | 'unauthorized';

interface AutosaveOptions {
  readonly repository: MapRepository;
  readonly now: () => Date;
  readonly onUnauthorized: () => void;
  // A put resolved while its map was still stable.
  readonly onSaved: () => void;
  // A write started or settled, so the save state may have changed (design D10).
  readonly onProgress?: () => void;
}

export interface Autosave {
  // A stable map was observed; a new identity restarts the debounce timer.
  observe(map: MindMap): void;
  // Write an unstored pending map before adopting the loaded or restored baseline.
  rebase(map: MindMap): void;
  // Write a pending map now, or else wait for the write of this baseline still in flight; resolves
  // once that write settles and never rejects.
  flush(): Promise<FlushOutcome>;
  // The save state of the editor's map against the writes so far (save-state.ts).
  stateOf(map: MindMap | null): SaveState;
}

export function createAutosave(options: AutosaveOptions): Autosave {
  const { repository, now, onUnauthorized, onSaved, onProgress } = options;
  const tracker = createSaveTracker();
  // Pending = the stable map is not the map the last write started with (identity, never deep
  // equality: only a new map object is a change).
  let stable: MindMap | null = null;
  let written: MindMap | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The newest write since the last rebase, until it settles.
  let inFlight: Promise<FlushOutcome> | undefined;

  const clearTimer = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };

  const failed = (sent: MindMap, seq: number, error: unknown): void => {
    if (tracker.failed(seq) || (stable === sent && !tracker.isStored(sent))) written = null;
    // Any other rejection (quota, a dropped connection, ...) only changes the save state.
    if (error instanceof StorageUnauthorizedError) onUnauthorized();
  };

  const succeeded = (sent: MindMap, seq: number): void => {
    const isStable = stable === sent;
    if (tracker.succeeded(seq, isStable ? sent : null) && isStable) written = sent;
    if (isStable) onSaved();
  };

  // Stamped when the write starts; the stamp stays out of the store, so map identity is unchanged
  // for subscribers and the write cannot schedule another one. Concurrent writes are not
  // serialised: storage keeps them in start order. A failed map becomes pending again when its
  // failure counts for the save state (so a retry while `failed` always writes the stable map), or
  // when it is still the stable map and the tracker has not stored it; a failure that does not
  // count never makes a stored stable map pending again. A newer change or a load is never
  // overwritten by a retry. A success of the stable map in the current epoch always counts
  // (save-state.ts) and marks it written; a detached or previous-epoch success leaves `written`.
  const write = async (sent: MindMap, seq: number): Promise<FlushOutcome> => {
    clearTimer();
    written = sent;
    onProgress?.();
    try {
      await repository.put({ ...sent, updatedAt: now().toISOString() });
    } catch (error) {
      failed(sent, seq, error);
      onProgress?.();
      return error instanceof StorageUnauthorizedError ? 'unauthorized' : 'failed';
    }
    succeeded(sent, seq);
    onProgress?.();
    return 'saved';
  };

  const pending = (): MindMap | null => (stable !== null && stable !== written ? stable : null);

  const writePending = (): Promise<FlushOutcome> => {
    const map = pending();
    if (map === null) return inFlight ?? Promise.resolve('saved');
    const running = write(map, tracker.start()).finally(() => {
      if (inFlight === running) inFlight = undefined;
    });
    inFlight = running;
    return running;
  };

  return {
    observe(map) {
      if (map === stable) return;
      stable = map;
      clearTimer();
      timer = setTimeout(() => void writePending(), AUTOSAVE_DELAY_MS);
    },

    // A failed retry can leave an already stored map pending. Writing it again here
    // would queue the old document after a successful version restore.
    rebase(map) {
      const previous = pending();
      if (previous !== null && !tracker.isStored(previous)) void write(previous, DETACHED_WRITE);
      clearTimer();
      inFlight = undefined;
      stable = map;
      written = map;
      tracker.rebase(map);
    },

    flush: writePending,

    stateOf: (map) => tracker.stateOf(map),
  };
}
