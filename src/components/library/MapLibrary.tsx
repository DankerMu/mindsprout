import { nanoid } from 'nanoid';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { deleteMap } from '../../contexts/map/application/delete-map';
import { renameMap } from '../../contexts/map/application/rename-map';
import { isUntouchedMap, NEW_MAP_TITLE } from '../../contexts/map/application/untouched-map';
import {
  StorageUnauthorizedError,
  UnsupportedSchemaVersionError,
} from '../../contexts/map/domain/errors';
import { createMindMap } from '../../contexts/map/domain/create-mind-map';
import type { MapRepository, MapSummary } from '../../contexts/map/domain/map-repository';
import { byRecency } from '../../contexts/map/domain/summary-order';
import type { MindMap } from '../../contexts/map/domain/types';
import { formatTimestamp } from '../../shared/format-timestamp';
import { useSessionNavigation } from '../account/session-navigation';
import { StatusLayout } from '../StatusLayout';
import { textLinkClassName } from '../text-link';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Spinner } from '../ui/spinner';
import { cn } from '../ui/utils';
import { ListFailure } from './ListFailure';

// The inline rename form and delete confirmation: a static, in-flow block on its own line inside the
// row (the UA's absolute dialog position and Canvas colours are reset).
const INLINE_PANEL =
  'static m-0 flex max-w-full basis-full flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border bg-muted p-3 text-foreground';
const STATUS_LINE = 'basis-full text-sm text-muted-foreground';
const ALERT_LINE = 'basis-full text-sm text-destructive';

interface LibraryLifetime {
  cancelled: boolean;
  pending: boolean;
}

function isCancelled(lifetime: LibraryLifetime): boolean {
  return lifetime.cancelled;
}

// Design D14 "Empty-map reuse": reads the candidates one at a time, in list order (newest first),
// and resolves to the id of the first untouched one. A failed read (a reject, or a map gone since
// the list) or an ended library stops the reads and resolves to undefined.
async function newestUntouched(
  repository: MapRepository,
  candidates: MapSummary[],
  lifetime: LibraryLifetime,
): Promise<string | undefined> {
  for (const { id } of candidates) {
    let stored: MindMap | undefined;
    try {
      stored = await repository.get(id);
    } catch {
      return undefined;
    }
    if (isCancelled(lifetime) || stored === undefined) return undefined;
    if (isUntouchedMap(stored)) return id;
  }
  return undefined;
}

type LibraryState = { repository: MapRepository } & (
  { status: 'error' } | { status: 'ready'; maps: MapSummary[]; lifetime: LibraryLifetime }
);

interface MutationSession {
  lifetime: LibraryLifetime;
  id: string;
  title: string;
  trigger: HTMLButtonElement;
  pending: boolean;
  error: string | null;
}

function ownsSession(
  lifetime: LibraryLifetime | null,
  session: MutationSession,
): lifetime is LibraryLifetime {
  return lifetime !== null && session.lifetime === lifetime;
}

function activeSession(loaded: LibraryState | null, session: MutationSession | null) {
  if (loaded?.status !== 'ready') return null;
  return session?.lifetime === loaded.lifetime ? session : null;
}

function RenameForm({
  session,
  onCancel,
  onSave,
}: {
  session: MutationSession;
  onCancel: () => void;
  onSave: (title: string) => void;
}) {
  const [title, setTitle] = useState(session.title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  return (
    <form
      className={INLINE_PANEL}
      aria-label={`重命名 ${session.title}`}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(title);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
    >
      <Label className="min-w-0 flex-wrap">
        标题
        <Input
          ref={input}
          className="w-auto bg-background"
          value={title}
          disabled={session.pending}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
      </Label>
      <Button type="submit" variant="default" disabled={session.pending}>
        保存
      </Button>
      <Button disabled={session.pending} onClick={onCancel}>
        取消
      </Button>
      {session.pending && (
        <p role="status" className={STATUS_LINE}>
          正在保存…
        </p>
      )}
      {session.error !== null && (
        <p role="alert" className={ALERT_LINE}>
          {session.error}
        </p>
      )}
    </form>
  );
}

function DeleteConfirmation({
  session,
  onCancel,
  onConfirm,
}: {
  session: MutationSession;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  return (
    <dialog
      open
      className={INLINE_PANEL}
      aria-label={`删除 ${session.title}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
    >
      <p className="basis-full text-sm">确定永久删除“{session.title}”吗？</p>
      <Button ref={cancel} disabled={session.pending} onClick={onCancel}>
        取消
      </Button>
      <Button className="text-destructive" disabled={session.pending} onClick={onConfirm}>
        确认删除
      </Button>
      {session.pending && (
        <p role="status" className={STATUS_LINE}>
          正在删除…
        </p>
      )}
      {session.error !== null && (
        <p role="alert" className={ALERT_LINE}>
          {session.error}
        </p>
      )}
    </dialog>
  );
}

type StartMutation = (
  action: 'rename' | 'delete',
  summary: MapSummary,
  trigger: HTMLButtonElement,
) => void;

function LibraryRows({
  maps,
  pending,
  onAction,
  renderAction,
}: {
  maps: MapSummary[];
  pending: boolean;
  onAction: StartMutation;
  renderAction: (id: string) => ReactNode;
}) {
  return (
    <ul role="list" className="m-0 w-full list-none p-0">
      {maps.map((summary) => {
        const { id, title, updatedAt } = summary;
        return (
          <li
            key={id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border py-2"
          >
            <Link
              href={`/maps/${encodeURIComponent(id)}`}
              className={cn(textLinkClassName, 'min-w-0')}
            >
              {title}
            </Link>
            {/* Spec map-library "Row time carries its label": the label stays outside <time>. */}
            <span className="text-sm text-muted-foreground">
              更新于 <time dateTime={updatedAt}>{formatTimestamp(updatedAt)}</time>
            </span>
            <Button
              className="ml-auto"
              aria-label={`重命名 ${title}`}
              disabled={pending}
              onClick={(event) => {
                onAction('rename', summary, event.currentTarget);
              }}
            >
              重命名
            </Button>
            <Button
              aria-label={`删除 ${title}`}
              disabled={pending}
              onClick={(event) => {
                onAction('delete', summary, event.currentTarget);
              }}
            >
              删除
            </Button>
            {renderAction(id)}
          </li>
        );
      })}
    </ul>
  );
}

export function MapLibrary({
  repository,
  navigate,
}: {
  repository: MapRepository;
  navigate: (href: string) => void;
}) {
  const { captureEpoch, canRedirectOnExpiry } = useSessionNavigation();
  const [loaded, setLoaded] = useState<LibraryState | null>(null);
  // 重试 bumps it: the load effect runs again with a fresh lifetime and session epoch.
  const [listAttempt, setListAttempt] = useState(0);
  const activeLifetime = useRef<LibraryLifetime | null>(null);
  const [creation, setCreation] = useState<{
    lifetime: LibraryLifetime;
    status: 'pending' | 'failed';
  } | null>(null);
  const [renaming, setRenaming] = useState<MutationSession | null>(null);
  const [deleting, setDeleting] = useState<MutationSession | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const renameSession = activeSession(loaded, renaming);
  const deleteSession = activeSession(loaded, deleting);
  useEffect(() => {
    if (renameSession !== null || deleteSession !== null) return;
    if (returnFocus.current?.isConnected) returnFocus.current.focus();
    else if (returnFocus.current !== null) createButton.current?.focus();
    returnFocus.current = null;
  }, [renameSession, deleteSession]);
  useEffect(() => {
    const lifetime: LibraryLifetime = { cancelled: false, pending: false };
    activeLifetime.current = lifetime;
    const epoch = captureEpoch();
    void repository.list().then(
      (maps) => {
        if (!lifetime.cancelled) setLoaded({ status: 'ready', maps, repository, lifetime });
      },
      (error: unknown) => {
        if (lifetime.cancelled) return;
        if (error instanceof StorageUnauthorizedError) {
          if (!canRedirectOnExpiry(epoch)) return;
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Decision 0025: expired loads require a fresh document.
          window.location.assign('/login?next=' + encodeURIComponent(window.location.pathname));
          return;
        }
        setLoaded({ status: 'error', repository });
      },
    );
    return () => {
      lifetime.cancelled = true;
    };
  }, [repository, captureEpoch, canRedirectOnExpiry, listAttempt]);
  async function create(listed: MapSummary[]) {
    const lifetime = activeLifetime.current;
    if (lifetime === null || isCancelled(lifetime) || lifetime.pending) return;
    lifetime.pending = true;
    setCreation({ lifetime, status: 'pending' });
    setRenaming(null);
    setDeleting(null);
    const candidates = listed.filter(({ title }) => title === NEW_MAP_TITLE);
    // No await without candidates: the create below starts within the click, as before.
    if (candidates.length > 0) {
      const reusable = await newestUntouched(repository, candidates, lifetime);
      if (isCancelled(lifetime)) return;
      if (reusable !== undefined) {
        navigate(`/maps/${encodeURIComponent(reusable)}`);
        return;
      }
    }
    const map = createMindMap({
      id: nanoid(),
      rootId: nanoid(),
      title: NEW_MAP_TITLE,
      rootText: NEW_MAP_TITLE,
    });
    try {
      await repository.put(map);
    } catch {
      if (isCancelled(lifetime)) return;
      lifetime.pending = false;
      setCreation({ lifetime, status: 'failed' });
      return;
    }
    if (!isCancelled(lifetime)) navigate(`/maps/${encodeURIComponent(map.id)}`);
  }
  function closeRename(session: MutationSession) {
    returnFocus.current = session.trigger;
    setRenaming(null);
  }
  async function saveRename(title: string) {
    const session = renameSession;
    const lifetime = activeLifetime.current;
    if (
      session === null ||
      !ownsSession(lifetime, session) ||
      lifetime.pending ||
      isCancelled(lifetime)
    )
      return;
    const { id } = session;
    lifetime.pending = true;
    setRenaming({ ...session, pending: true, error: null });
    try {
      const saved = await renameMap(repository, id, title, {
        isActive: () => !isCancelled(lifetime),
      });
      if (isCancelled(lifetime) || saved === undefined) return;
      lifetime.pending = false;
      setLoaded((current) => {
        if (current?.status !== 'ready' || current.lifetime !== lifetime) return current;
        const maps = current.maps.map((summary) =>
          summary.id === id ? { id, title: saved.title, updatedAt: saved.updatedAt } : summary,
        );
        return { ...current, maps: maps.sort(byRecency) };
      });
      closeRename(session);
    } catch (error) {
      if (isCancelled(lifetime)) return;
      lifetime.pending = false;
      setRenaming({
        ...session,
        pending: false,
        error:
          error instanceof UnsupportedSchemaVersionError
            ? '此导图由更新版本创建'
            : '保存失败，请重试',
      });
    }
  }
  function closeDelete(session: MutationSession) {
    returnFocus.current = session.trigger;
    setDeleting(null);
  }
  async function confirmDelete() {
    const session = deleteSession;
    const lifetime = activeLifetime.current;
    if (
      session === null ||
      !ownsSession(lifetime, session) ||
      lifetime.pending ||
      isCancelled(lifetime)
    )
      return;
    const { id } = session;
    lifetime.pending = true;
    setDeleting({ ...session, pending: true, error: null });
    try {
      await deleteMap(repository, id);
      if (isCancelled(lifetime)) return;
      lifetime.pending = false;
      setLoaded((current) => {
        if (current?.status !== 'ready' || current.lifetime !== lifetime) return current;
        return { ...current, maps: current.maps.filter((summary) => summary.id !== id) };
      });
      closeDelete(session);
    } catch {
      if (isCancelled(lifetime)) return;
      lifetime.pending = false;
      setDeleting({ ...session, pending: false, error: '保存失败，请重试' });
    }
  }
  if (loaded?.repository !== repository) return <Spinner>正在加载导图…</Spinner>;
  if (loaded.status === 'error')
    return (
      <ListFailure
        onRetry={() => {
          // Back to loading first: the spinner replaces 重试, so a second click sends no read.
          setLoaded(null);
          setListAttempt((attempt) => attempt + 1);
        }}
      />
    );
  const creationStatus = creation?.lifetime === loaded.lifetime ? creation.status : 'idle';
  const pending = loaded.lifetime.pending;
  const openAction: StartMutation = (action, { id, title }, trigger) => {
    const { lifetime } = loaded;
    if (lifetime.pending) return;
    const session = { lifetime, id, title, trigger, pending: false, error: null };
    setCreation(null);
    setRenaming(action === 'rename' ? session : null);
    setDeleting(action === 'delete' ? session : null);
  };
  const createAction = (
    <>
      <Button
        ref={createButton}
        variant="default"
        disabled={pending}
        onClick={() => {
          void create(loaded.maps);
        }}
      >
        新建导图
      </Button>
      {creationStatus === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          保存失败，请重试
        </p>
      )}
    </>
  );
  return (
    <section aria-label="导图列表" className="flex flex-col items-start gap-4">
      {loaded.maps.length === 0 ? (
        <div className="w-full">
          <StatusLayout
            headingLevel={2}
            heading="还没有导图"
            sentence="输入一个主题，AI 会生成一张导图骨架；也可以从空白导图开始手动编辑。"
            action={createAction}
          />
        </div>
      ) : (
        createAction
      )}
      <LibraryRows
        maps={loaded.maps}
        pending={pending}
        onAction={openAction}
        renderAction={(id) => {
          if (renameSession?.id === id) {
            return (
              <RenameForm
                session={renameSession}
                onCancel={() => {
                  if (!renameSession.lifetime.pending) closeRename(renameSession);
                }}
                onSave={(title) => {
                  void saveRename(title);
                }}
              />
            );
          }
          if (deleteSession?.id === id) {
            return (
              <DeleteConfirmation
                session={deleteSession}
                onCancel={() => {
                  if (!deleteSession.lifetime.pending) closeDelete(deleteSession);
                }}
                onConfirm={() => {
                  void confirmDelete();
                }}
              />
            );
          }
          return null;
        }}
      />
    </section>
  );
}
