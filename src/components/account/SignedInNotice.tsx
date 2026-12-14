'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { readCookie, SESSION_BINDING_COOKIE } from '../../shared/session-binding';
import { textLinkClassName } from '../text-link';
import { loadSession, type SessionInfo } from './session-read';

// Design D12: a signed-in visitor on a public form keeps the form and learns who is signed in.
// No binding cookie means no session to show, so a signed-out visit sends no read and logs no 401.
export function SignedInNotice() {
  const [session, setSession] = useState<SessionInfo>();
  const read = useRef<Promise<SessionInfo | undefined>>(undefined);
  useEffect(() => {
    if (readCookie(document.cookie, SESSION_BINDING_COOKIE) === undefined) return;
    let live = true;
    read.current ??= loadSession();
    void read.current.then((result) => {
      if (live) setSession(result);
    });
    return () => {
      live = false;
    };
  }, []);

  return session ? (
    <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
      <span>{`已登录为 ${session.username}`}</span>
      <Link href="/" className={textLinkClassName}>
        进入导图库
      </Link>
    </p>
  ) : null;
}
