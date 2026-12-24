import { useState, type RefObject } from 'react';
import type { MapVersionSummary } from '../../contexts/map/domain/map-versions';
import { formatTimestamp } from '../../shared/format-timestamp';
import { Button } from '../ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from '../ui/dialog';
import { Spinner } from '../ui/spinner';
import { selectMap, useEditorStore, useEditorSession } from './EditorSession';

type Read =
  { status: 'pending' } | { status: 'failed' } | { status: 'ready'; rows: MapVersionSummary[] };

function VersionList({ read, retry }: { read: Read; retry: () => void }) {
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
    <ul className="divide-y divide-border overflow-y-auto">
      {read.rows.map((row) => (
        <li key={row.id} className="py-2">
          {formatTimestamp(row.createdAt)} · {row.nodeCount} 个节点
        </li>
      ))}
    </ul>
  );
}

// The dialog outlives the overflow popup that opened it. Start one read per
// activation; closing or reopening invalidates that read, including its errors.
export function useVersionHistory(returnTo: RefObject<HTMLButtonElement | null>) {
  const { versions, store } = useEditorSession();
  const disabled = useEditorStore((state) => state.generating);
  const [read, setRead] = useState<Read | null>(null);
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
      onOpenChange={() => {
        setRead(null);
      }}
    >
      <DialogContent
        finalFocus={returnTo}
        className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto]"
      >
        <DialogTitle>版本历史</DialogTitle>
        <VersionList read={read} retry={open} />
        <DialogFooter>
          <DialogClose render={<Button />}>关闭</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return { disabled, open, dialog };
}
