'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import {
  createEditorStore,
  type EditorState,
} from '../../contexts/map/application/editor-store/editor-store';
import type { ChatHistory } from '../../contexts/map/domain/chat-history';
import type { AiSource, AiStatus } from '../../contexts/map/domain/generate-source';
import type { MapRepository } from '../../contexts/map/domain/map-repository';
import type { MapVersions } from '../../contexts/map/domain/map-versions';
import type { MindMap } from '../../contexts/map/domain/types';

// One editor store per opened map (design D7, "Fixture — issue #16"): created on mount with the
// session repository, loaded with the stored map (load is not an edit, so opening writes nothing),
// and flushed when the page is hidden or the editor unmounts, after stopping a running generation
// ("Issue #310 Fixture Triage"). Client-side navigation fires no pagehide (#10 handoff), hence
// the unmount flush. flush reaches repository.put synchronously; the same adapter's ordered queue
// keeps later reads behind that write (#11, #13 handoffs). Only an idle queue starts the network
// request synchronously.

const EditorStoreContext = createContext<{
  store: StoreApi<EditorState>;
  versions: MapVersions | undefined;
} | null>(null);

export function EditorSession({
  map,
  repository,
  generateSource,
  aiStatus,
  chatHistory,
  versions,
  children,
}: {
  map: MindMap;
  repository: MapRepository;
  generateSource?: AiSource;
  aiStatus?: AiStatus;
  chatHistory?: ChatHistory;
  versions?: MapVersions;
  children: ReactNode;
}) {
  const [session] = useState(() => {
    const created = createEditorStore({
      repository,
      ...(generateSource === undefined ? {} : { generateSource }),
      ...(aiStatus === undefined ? {} : { aiStatus }),
      ...(chatHistory === undefined ? {} : { chatHistory }),
      ...(versions === undefined ? {} : { versions }),
    });
    created.getState().load(map);
    return { store: created, versions };
  });
  const { store } = session;
  useEffect(() => {
    void store.getState().checkAiStatus();
    // Stop first: it ends the generate group synchronously, so the flush saves the partial map.
    // stopGeneration does nothing when idle.
    const leave = (): void => {
      store.getState().stopGeneration();
      void store.getState().flush();
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [store]);
  // Design D10: while the map is saving or failed, unloading the document asks first (the browser's
  // own wording). The selector flips only between saved and unsaved, so this re-renders rarely and
  // the unchanged children bail out. Client-side navigation unloads nothing and asks nothing.
  const unsaved = useStore(store, (state) => state.saveState !== 'saved');
  useEffect(() => {
    if (!unsaved) return;
    const confirmLeave = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', confirmLeave);
    return () => {
      window.removeEventListener('beforeunload', confirmLeave);
    };
  }, [unsaved]);
  return <EditorStoreContext value={session}>{children}</EditorStoreContext>;
}

export function useEditorSession() {
  const session = useContext(EditorStoreContext);
  if (session === null) throw new Error('useEditorStore must be used inside EditorSession');
  return session;
}

export function useEditorStoreApi(): StoreApi<EditorState> {
  return useEditorSession().store;
}

// The React binding of the session's store.
export function useEditorStore<T>(selector: (state: EditorState) => T): T {
  return useStore(useEditorStoreApi(), selector);
}

// The session's map. EditorSession loads one before providing the store and no action unloads it,
// so a null map here is a programming error, not a state to render.
export function selectMap(state: EditorState): MindMap {
  if (state.map === null) throw new Error('selectMap: the editor store has no map loaded');
  return state.map;
}
