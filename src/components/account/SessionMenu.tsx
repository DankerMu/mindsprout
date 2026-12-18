'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { textLinkClassName } from '@/components/text-link';
import { Button } from '@/components/ui/button';
import { useSessionNavigation } from './session-navigation';
import { loadSession, type SessionInfo } from './session-read';
import { ThemeSwitch } from './ThemeSwitch';

export interface SessionMenuState {
  session: SessionInfo | undefined;
  signOut: () => Promise<void>;
  failed: boolean;
}

// The signed-in session and its sign-out, read once per caller. The inline menu and the editor's
// overflow entries (design D13) present the same state, so a page that shows both calls this once.
export function useSessionMenu(): SessionMenuState {
  const router = useRouter();
  const { signOutStarted } = useSessionNavigation();
  const [failed, setFailed] = useState(false);
  const [session, setSession] = useState<SessionInfo>();
  const request = useRef<Promise<SessionInfo | undefined>>(undefined);
  useEffect(() => {
    let cancelled = false;
    request.current ??= loadSession();
    void request.current.then((result) => {
      if (!cancelled) setSession(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function signOut() {
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (response.ok) {
        signOutStarted();
        router.push('/login');
        return;
      }
    } catch {
      // Network failure leaves the current session menu available.
    }
    setFailed(true);
  }

  return { session, signOut, failed };
}

export function SignOutAlert() {
  return (
    <span role="alert" className="text-destructive">
      请求失败，请重试
    </span>
  );
}

// The inline presentation. `showAlert={false}` leaves the refused sign-out's alert to a page that
// renders it once where every width shows it (the editor header's alert slot).
export function SessionMenuView({
  session,
  signOut,
  failed,
  showAlert = true,
}: SessionMenuState & { showAlert?: boolean }) {
  return session ? (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span
        data-testid="session-username"
        title={session.username}
        // A flex item is already a block box, so the width cap alone makes the ellipsis apply.
        className="max-w-40 truncate text-muted-foreground"
      >
        {session.username}
      </span>
      {session.isAdmin && (
        <Link href="/admin" className={textLinkClassName}>
          管理后台
        </Link>
      )}
      <Link href="/settings" className={textLinkClassName}>
        模型设置
      </Link>
      <ThemeSwitch />
      <Button
        type="button"
        onClick={() => {
          void signOut();
        }}
      >
        退出登录
      </Button>
      {showAlert && failed && <SignOutAlert />}
    </div>
  ) : null;
}

export function SessionMenu() {
  return <SessionMenuView {...useSessionMenu()} />;
}
