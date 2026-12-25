'use client';

import { useId, useRef, useState } from 'react';
import {
  readCookie,
  SESSION_BINDING_COOKIE,
  SESSION_BINDING_HEADER,
} from '@/shared/session-binding';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { ProviderSettingsForm } from './ProviderSettingsForm';

const MESSAGES = {
  short: '密码至少 6 位',
  incorrect: '当前密码不正确',
  expired: '登录已过期，请在新标签页重新登录后继续编辑',
  failed: '修改失败，请重试',
  changed: '密码已修改，其它设备已退出登录',
};

type Result = keyof typeof MESSAGES;

async function requestChange(
  binding: string,
  currentPassword: string,
  newPassword: string,
): Promise<Result> {
  try {
    const response = await fetch('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [SESSION_BINDING_HEADER]: binding },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (response.status === 204) return 'changed';
    if (response.status === 403) return 'incorrect';
    if (response.status === 401) return 'expired';
    return 'failed';
  } catch {
    return 'failed';
  }
}

function PasswordForm() {
  const title = useId();
  const current = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLInputElement>(null);
  // Never adopt a different account's cookie while this section is open.
  const [binding] = useState(() =>
    typeof document === 'undefined'
      ? ''
      : (readCookie(document.cookie, SESSION_BINDING_COOKIE) ?? ''),
  );
  const [message, setMessage] = useState<Result | 'pending' | null>(null);
  const pending = message === 'pending';

  async function submit(form: HTMLFormElement) {
    if (pending || !next.current || !current.current) return;
    const password = next.current.value;
    if (password.length < 6) {
      setMessage('short');
      return;
    }
    setMessage('pending');
    const result = await requestChange(binding, current.current.value, password);
    if (result === 'changed') form.reset();
    setMessage(result);
  }

  const field = (item: 'current' | 'new', error: 'incorrect' | 'short') => {
    const id = title + '-' + item;
    const invalid = message === error;
    return (
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>{item === 'current' ? '当前密码' : '新密码'}</Label>
        <Input
          id={id}
          type="password"
          ref={item === 'current' ? current : next}
          autoComplete={item + '-password'}
          disabled={pending}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? id + '-error' : undefined}
        />
        {invalid && (
          <p id={id + '-error'} role="alert" className="text-sm text-destructive">
            {MESSAGES[error]}
          </p>
        )}
      </div>
    );
  };

  return (
    <form
      aria-labelledby={title}
      method="post"
      className="flex flex-col gap-4 border-t border-border pt-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      <h2 id={title} className="text-lg font-semibold">
        修改密码
      </h2>
      {field('current', 'incorrect')}
      {field('new', 'short')}
      <Button className="self-start" type="submit" variant="default" disabled={pending}>
        修改密码
      </Button>
      {message === 'changed' && (
        <p role="status" className="text-sm">
          {MESSAGES.changed}
        </p>
      )}
      {(message === 'expired' || message === 'failed') && (
        <p role="alert" className="text-sm text-destructive">
          {MESSAGES[message]}
        </p>
      )}
    </form>
  );
}

export function SettingsForms() {
  return (
    <>
      <ProviderSettingsForm />
      <PasswordForm />
    </>
  );
}
