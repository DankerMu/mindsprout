'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { safeNextPath } from '../../shared/safe-next-path';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { useSessionNavigation } from './session-navigation';

const ERROR_MESSAGES: Record<number, string> = {
  400: '请输入用户名和密码',
  401: '用户名或密码错误',
  409: '用户名已被占用',
};
const REQUEST_FAILED = '请求失败，请重试';
// A label above its field: the label wraps the input, so the accessible name stays its text.
const FIELD = 'flex-col items-start';
const LINK =
  'rounded-sm font-medium text-foreground underline underline-offset-4 outline-none hover:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50';

export function CredentialsForm({
  mode,
  next,
  native = false,
}: {
  mode: 'login' | 'register';
  next: string | null;
  native?: boolean;
}) {
  const router = useRouter();
  const { publicAuthMounted, resumeAuthenticatedNavigation } = useSessionNavigation();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    publicAuthMounted();
    form.current?.setAttribute('data-hydrated', 'true');
  }, [publicAuthMounted]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>();
  const label = mode === 'login' ? '登录' : '注册';
  const otherPath = mode === 'login' ? '/register' : '/login';
  const destination = safeNextPath(next);
  const query = next === null ? '' : `?next=${encodeURIComponent(destination)}`;

  async function submit(credentials: FormData) {
    const username = credentials.get('username');
    const password = credentials.get('password');
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (response.ok) {
        resumeAuthenticatedNavigation();
        router.push(destination);
      } else {
        setError(ERROR_MESSAGES[response.status] ?? REQUEST_FAILED);
      }
    } catch {
      setError(REQUEST_FAILED);
    } finally {
      setPending(false);
    }
  }

  return (
    <main data-testid={`${mode}-ready`} className="mx-auto flex max-w-sm flex-col gap-6 px-4 py-16">
      <h1 className="text-xl font-semibold text-foreground">{label}</h1>
      <form
        ref={form}
        aria-label={label}
        method="post"
        action={`/native-auth/${mode}${query}`}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const credentials = new FormData(event.currentTarget);
          void submit(credentials);
        }}
      >
        <Label className={FIELD}>
          用户名
          <Input name="username" autoComplete="username" />
        </Label>
        <Label className={FIELD}>
          密码
          <Input
            name="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />
        </Label>
        <Button type="submit" variant="default" disabled={pending} className="w-full">
          {label}
        </Button>
        {pending && (
          <p role="status" className="text-sm text-muted-foreground">
            提交中…
          </p>
        )}
        <CredentialFeedback native={native} error={error} returnHref={`/${mode}${query}`} />
      </form>
      <p className="text-sm text-muted-foreground">
        {mode === 'login' ? '还没有账号？' : '已有账号？'}
        <Link href={`${otherPath}${query}`} className={`ml-1 ${LINK}`}>
          {mode === 'login' ? '注册' : '登录'}
        </Link>
      </p>
    </main>
  );
}

function CredentialFeedback({
  native,
  error,
  returnHref,
}: {
  native: boolean;
  error: string | null | undefined;
  returnHref: string;
}) {
  const nativeNotice = native && error === undefined;
  const message = nativeNotice ? '请启用 JavaScript 或等待页面加载后重试。' : error;
  return message ? (
    <>
      <p role="alert" className="text-sm text-destructive">
        {message}
      </p>
      {nativeNotice && (
        <Link href={returnHref} className={`self-start text-sm ${LINK}`}>
          返回表单
        </Link>
      )}
    </>
  ) : null;
}
