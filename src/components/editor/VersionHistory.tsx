import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { MapVersionSummary } from '../../contexts/map/domain/map-versions';
import { formatTimestamp } from '../../shared/format-timestamp';
import { ConfirmDialog } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from '../ui/dialog';
import { Spinner } from '../ui/spinner';
import { selectMap, useEditorStore, useEditorSession } from './EditorSession';

type Read =
  { status: 'pending' } | { status: 'failed' } | { status: 'ready'; rows: MapVersionSummary[] };

function VersionList({ read, retry, close }: { read: Read; retry: () => void; close: () => void }) {
  const { store } = useEditorSession();
  const restoring = useEditorStore((state) => state.restoring);
  const [failed, setFailed] = useState(false);
  async function restore(row: MapVersionSummary) {
    setFailed(false);
    try {
      const outcome = await store.getState().restoreVersion(row);
      if (outcome === 'restored' || outcome === 'unauthorized') close();
      else if (outcome === 'failed') setFailed(true);
    } catch {
      // The store can refuse synchronously, for example during an open edit group.
      setFailed(true);
    }
  }
  if (read.status === 'pending') return <Spinner>正在读取版本…</Spinner>;
  if (read.status === 'failed')
    return (
      <div className="flex items-center justify-between gap-2">
        <p role="alert">读取版本失败</p>
        <Button onClick={retry}>重试</Button>
      </div>
    );
  if (!read.rows.length)
    return (
      <p className="text-muted-foreground">
        还没有历史版本。保存修改后，系统大约每 10 分钟留一个版本，最多保留 20 个。
      </p>
    );
  return (
    <div className="flex min-h-0 flex-col gap-2">
      {restoring && <Spinner>正在恢复…</Spinner>}
      {failed && (
        <p role="alert" className="text-destructive">
          恢复失败，请重试
        </p>
      )}
      <ul className="divide-y divide-border overflow-y-auto">
        {read.rows.map((row) => {
          const time = formatTimestamp(row.createdAt);
          return (
            <li key={row.id} className="flex items-center justify-between gap-2 py-2">
              <span>
                {time} · {row.nodeCount} 个节点
              </span>
              <ConfirmDialog
                triggerLabel="恢复"
                trigger={{ 'aria-label': '恢复 ' + time + ' 的版本' }}
                disabled={restoring}
                question={'恢复到 ' + time + ' 的版本吗？当前内容会先存为一个版本。'}
                confirmLabel="恢复"
                onConfirm={() => {
                  void restore(row);
                }}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// The dialog outlives the overflow popup that opened it. Start one read per
// activation; closing or reopening invalidates that read, including its errors.
export function useVersionHistory(returnTo: RefObject<HTMLButtonElement | null>) {
  const { versions, store } = useEditorSession();
  const disabled = useEditorStore((state) => state.generating);
  const restoring = useEditorStore((state) => state.restoring);
  const close = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState<Read | null>(null);
  // The confirmation cannot return focus to its now-disabled trigger.
  useLayoutEffect(() => {
    if (restoring) popup.current?.focus({ preventScroll: true });
  }, [restoring]);
  async function load() {
    const state = store.getState();
    if (state.generating) return;
    const pending: Read = { status: 'pending' };
    setRead(pending);
    let result: Read;
    try {
      const rows = await versions?.list(selectMap(state).id);
      result = rows ? { status: 'ready', rows } : { status: 'failed' };
    } catch {
      result = { status: 'failed' };
    }
    setRead((current) => (current === pending ? result : current));
  }
  function open() {
    void load();
  }
  const dialog = read && (
    <Dialog
      open
      modal
      onOpenChange={(_, details) => {
        if (store.getState().restoring) details.cancel();
        else setRead(null);
      }}
    >
      <DialogContent
        ref={popup}
        onBlur={(event) => {
          // Cancelling dismissal alone still lets a backdrop press blur the popup.
          if (restoring && !event.currentTarget.contains(event.relatedTarget)) {
            event.currentTarget.focus({ preventScroll: true });
          }
        }}
        initialFocus={close}
        finalFocus={returnTo}
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] data-[nested-dialog-open]:opacity-40"
      >
        <DialogTitle>版本历史</DialogTitle>
        <VersionList
          read={read}
          retry={open}
          close={() => {
            setRead(null);
          }}
        />
        <DialogFooter>
          <DialogClose ref={close} disabled={restoring} render={<Button />}>
            关闭
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { disabled, open, dialog };
}
