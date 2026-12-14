import { StorageUnauthorizedError } from '../../domain/errors';
import type { MapRepository } from '../../domain/map-repository';
import type { MindMap } from '../../domain/types';
import { createSaveTracker, DETACHED_WRITE, type SaveState } from './save-state';

// Debounced map writes for the editor store (design D7, "Fixture — issue #13"). The store feeds
// it only stable maps (observed outside an open History group) and each load's baseline; this
// module decides when to put and classifies failures. It never touches store state itself.

// Spec "Autosave after every change": a map is persisted within 500 ms of the last change.
export const AUTOSAVE_DELAY_MS = 500;

interface AutosaveOptions {
  readonly repository: MapRepository;
  readonly now: () => Date;
  readonly onUnauthorized: () => void;
  // A put rejected with anything else (quota, a dropped connection, ...).
  readonly onFailed: () => void;
  // A put resolved while its map was still stable.
  readonly onSaved: () => void;
  // A write started or settled, so the save state may have changed (design D10).
  readonly onProgress?: () => void;
}

export interface Autosave {
  // A stable map was observed; a new identity restarts the debounce timer.
  observe(map: MindMap): void;
  // load: start the write of a pending map, then take `map` as the unwritten-but-saved baseline.
  rebase(map: MindMap): void;
  // Write a pending map now; resolves once that write settles and never rejects.
  flush(): Promise<void>;
  // The save state of the editor's map against the writes so far (save-state.ts).
  stateOf(map: MindMap | null): SaveState;
}

export function createAutosave(options: AutosaveOptions): Autosave {
  const { repository, now, onUnauthorized, onFailed, onSaved, onProgress } = options;
  const tracker = createSaveTracker();
  // Pending = the stable map is not the map the last write started with (identity, never deep
  // equality: only a new map object is a change).
  let stable: MindMap | null = null;
  let written: MindMap | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };

  // Stamped when the write starts; the stamp stays out of the store, so map identity is unchanged
  // for subscribers and the write cannot schedule another one. Concurrent writes are not
  // serialised: storage keeps them in start order. A failed map becomes pending again only while
  // it is still the stable map, so a newer change or a load is never overwritten by a retry; a
  // failure that counts for the save state makes the stable map pending again, so a retry while
  // `failed` always writes it. A stored stable map is not pending, whatever failed before it.
  const write = async (sent: MindMap, seq: number): Promise<void> => {
    clearTimer();
    written = sent;
    onProgress?.();
    try {
      await repository.put({ ...sent, updatedAt: now().toISOString() });
    } catch (error) {
      if (tracker.failed(seq) || stable === sent) written = null;
      if (error instanceof StorageUnauthorizedError) onUnauthorized();
      else onFailed();
      onProgress?.();
      return;
    }
    tracker.succeeded(seq, stable === sent ? sent : null);
    if (stable === sent) {
      written = sent;
      onSaved();
    }
    onProgress?.();
  };

  const pending = (): MindMap | null => (stable !== null && stable !== written ? stable : null);

  const writePending = (): Promise<void> => {
    const map = pending();
    return map === null ? Promise.resolve() : write(map, tracker.start());
  };

  return {
    observe(map) {
      if (map === stable) return;
      stable = map;
      clearTimer();
      timer = setTimeout(() => void writePending(), AUTOSAVE_DELAY_MS);
    },

    // The previous map's pending write is detached: it can never change the new map's state.
    rebase(map) {
      const previous = pending();
      if (previous !== null) void write(previous, DETACHED_WRITE);
      clearTimer();
      stable = map;
      written = map;
      tracker.rebase(map);
    },

    flush: writePending,

    stateOf: (map) => tracker.stateOf(map),
  };
}
