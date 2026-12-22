import { formatTimestamp } from '../../../../shared/format-timestamp';
import { StorageUnauthorizedError } from '../../domain/errors';
import type { MapVersions, MapVersionSummary } from '../../domain/map-versions';
import type { MindMap } from '../../domain/types';
import { HistoryError } from '../history/history';
import type { FlushOutcome } from './autosave';
import { raisedNotice, SESSION_EXPIRED_NOTICE, type NoticeSlice } from './notice';

// How a restore ended, for the 版本历史 dialog (design D8): `restored` and `unauthorized` close it;
// `failed` (404, 409, 500 or no response) keeps it open with 恢复失败，请重试; `save-failed` keeps it
// open with the save failure in the save state; `ignored` was a second invocation in flight.
export type RestoreOutcome = 'restored' | 'failed' | 'save-failed' | 'unauthorized' | 'ignored';

interface RestoreHost {
  readonly port: MapVersions | undefined;
  state(): { readonly restoring: boolean; readonly groupOpen: boolean };
  set(flags: { readonly restoring: boolean } | NoticeSlice): void;
  requireMap(action: string): MindMap;
  requireNotGenerating(action: string): void;
  requireIdle(action: string): void;
  refuse(code: 'no-source', message: string): never;
  flush(): Promise<FlushOutcome>;
  // The store's document-load path keeping the chat state, publishing `notice` in the same set().
  replace(map: MindMap, notice: NoticeSlice): void;
}

const ACTION = 'restoreVersion';

// Restoring a Map version (design D8): flush, post through the session's versions port, then
// replace the document. Refusals throw synchronously, like the AI entries (an open group refuses
// as History refuses Generate); the returned promise never rejects.
export function createRestore(host: RestoreHost) {
  const run = async (
    port: MapVersions,
    mapId: MindMap['id'],
    version: MapVersionSummary,
  ): Promise<RestoreOutcome> => {
    try {
      const saved = await host.flush();
      if (saved !== 'saved') return saved === 'unauthorized' ? 'unauthorized' : 'save-failed';
      const map = await port.restore(mapId, version.id);
      if (map === undefined) return 'failed';
      const time = formatTimestamp(version.createdAt);
      host.replace(map, raisedNotice(`已恢复到 ${time} 的版本`, 'info'));
      return 'restored';
    } catch (error) {
      if (!(error instanceof StorageUnauthorizedError)) return 'failed';
      host.set(SESSION_EXPIRED_NOTICE);
      return 'unauthorized';
    } finally {
      host.set({ restoring: false });
    }
  };

  return (version: MapVersionSummary): Promise<RestoreOutcome> => {
    if (host.state().restoring) return Promise.resolve('ignored');
    const map = host.requireMap(ACTION);
    host.requireNotGenerating(ACTION);
    const { port } = host;
    if (port === undefined) host.refuse('no-source', `${ACTION} needs a versions port`);
    host.requireIdle(ACTION);
    if (host.state().groupOpen) throw new HistoryError('group-open', `${ACTION} in an open group`);
    host.set({ restoring: true });
    return run(port, map.id, version);
  };
}
