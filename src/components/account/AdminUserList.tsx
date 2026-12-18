'use client';

import { useEffect, useRef, useState } from 'react';
import { formatTimestamp } from '../../shared/format-timestamp';
import { StatusLayout } from '../StatusLayout';
import { ConfirmDialog } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Spinner } from '../ui/spinner';
import { useSessionNavigation } from './session-navigation';

interface AccountInfo {
  id: string;
  username: string;
  createdAt: string;
  isAdmin: boolean;
}

type LoadState =
  | { status: 'loading' }
  | { status: 'forbidden' }
  | { status: 'expired' }
  | { status: 'error' }
  | { status: 'ready'; accounts: AccountInfo[] };

type ResetState =
  { status: 'idle' | 'pending' | 'error' } | { status: 'secret'; temporaryPassword: string };

function loginAfterExpiry() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Decision 0025: admin expiry requires a fresh document.
  window.location.assign('/login?next=%2Fadmin');
}

function TemporaryPassword({ password, onClose }: { password: string; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  return (
    // A static, in-flow block (not a modal): the UA's absolute position and Canvas colours are reset.
    <dialog
      open
      className="static m-0 flex max-w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border bg-muted p-3 text-foreground"
      aria-label="临时密码"
      aria-describedby="temporary-password-guidance"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onClose();
      }}
    >
      <p id="temporary-password-guidance" className="basis-full text-sm">
        临时密码仅显示一次，请选中并复制保存；关闭后将不再显示。
      </p>
      <Label className="min-w-0 flex-wrap">
        临时密码
        <Input
          ref={input}
          className="w-auto bg-background font-mono"
          readOnly
          autoComplete="off"
          value={password}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
          onClick={(event) => {
            event.currentTarget.select();
          }}
          onMouseUp={(event) => {
            event.preventDefault();
          }}
        />
      </Label>
      <Button onClick={onClose}>关闭</Button>
    </dialog>
  );
}
export function AdminUserList() {
  const { captureEpoch, canRedirectOnExpiry } = useSessionNavigation();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [reset, setReset] = useState<ResetState>({ status: 'idle' });
  const locked = useRef(false);
  const mounted = useRef(false);
  const trigger = useRef<HTMLButtonElement>(undefined);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    const isCurrent = () => !cancelled;
    async function load() {
      const epoch = captureEpoch();
      try {
        const response = await fetch('/api/admin/users');
        if (!isCurrent()) return;
        if (response.status === 401) {
          setState({ status: 'expired' });
          if (canRedirectOnExpiry(epoch)) loginAfterExpiry();
        } else if (response.status === 403) {
          setState({ status: 'forbidden' });
        } else if (response.status === 200) {
          const accounts = (await response.json()) as AccountInfo[];
          if (isCurrent()) setState({ status: 'ready', accounts });
        } else {
          setState({ status: 'error' });
        }
      } catch {
        if (isCurrent()) setState({ status: 'error' });
      }
    }
    void load();
    return () => {
      cancelled = true;
      mounted.current = false;
    };
  }, [captureEpoch, canRedirectOnExpiry]);

  async function resetPassword(id: string) {
    if (locked.current) return;
    locked.current = true;
    trigger.current = triggers.current.get(id);
    setReset({ status: 'pending' });
    const isCurrent = () => mounted.current;
    const epoch = captureEpoch();
    try {
      const response = await fetch(`/api/admin/users/${id}/password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!isCurrent()) return;
      if (response.status === 401) {
        setReset({ status: 'idle' });
        setState({ status: 'expired' });
        if (canRedirectOnExpiry(epoch)) loginAfterExpiry();
        return;
      }
      if (response.status !== 200) throw new Error('Reset failed');
      const { temporaryPassword } = (await response.json()) as { temporaryPassword: string };
      if (isCurrent()) setReset({ status: 'secret', temporaryPassword });
    } catch {
      if (!isCurrent()) return;
      locked.current = false;
      setReset({ status: 'error' });
    }
  }

  function closePassword() {
    setReset({ status: 'idle' });
    locked.current = false;
    // Restore focus after the reset buttons become enabled again.
    requestAnimationFrame(() => trigger.current?.focus());
  }

  if (state.status === 'loading') return <Spinner>正在读取用户列表</Spinner>;
  if (state.status === 'expired') return null;
  // Design D12 row 无权访问: level 2 under the page's h1 管理后台, and no action, because the page's
  // own 返回导图列表 link is the action (spec page-states: not a second link).
  if (state.status === 'forbidden')
    return <StatusLayout headingLevel={2} heading="无权访问" sentence="当前账号不是管理员。" />;
  if (state.status === 'error')
    return (
      <p role="alert" className="text-sm text-destructive">
        无法读取用户列表
      </p>
    );
  return (
    <>
      {/* Rows stay flat: the username span is each row's first child and the only one. */}
      <ul role="list" aria-label="用户列表" className="m-0 list-none border-t border-border p-0">
        {state.accounts.map(({ id, username, createdAt, isAdmin }) => (
          <li
            key={id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border py-2"
          >
            <span className="min-w-0 font-medium text-foreground">{username}</span>{' '}
            <time dateTime={createdAt} className="text-sm text-muted-foreground">
              {formatTimestamp(createdAt)}
            </time>{' '}
            {isAdmin && (
              <span className="rounded-md border border-border px-1.5 text-xs text-muted-foreground">
                管理员
              </span>
            )}
            <ConfirmDialog
              triggerLabel="重置密码"
              trigger={{
                'aria-label': `重置密码 ${username}`,
                className: 'ml-auto',
                ref: (button) => {
                  if (button) triggers.current.set(id, button);
                  else triggers.current.delete(id);
                },
              }}
              disabled={reset.status === 'pending' || reset.status === 'secret'}
              question={`确定重置 ${username} 的密码吗？重置后该用户的所有登录将失效`}
              confirmLabel="重置"
              onConfirm={() => {
                void resetPassword(id);
              }}
            />
          </li>
        ))}
      </ul>
      {reset.status === 'pending' && (
        <p role="status" className="text-sm text-muted-foreground">
          正在重置密码
        </p>
      )}
      {reset.status === 'error' && (
        <p role="alert" className="text-sm text-destructive">
          无法重置密码，请重试
        </p>
      )}
      {reset.status === 'secret' && (
        <TemporaryPassword password={reset.temporaryPassword} onClose={closePassword} />
      )}
    </>
  );
}
