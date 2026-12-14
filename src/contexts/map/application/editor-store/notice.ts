import { SESSION_EXPIRED } from './generation-notice';

// The editor's notice (design D11): one string, a level set where it is raised, and at most one
// action as plain data; the view owns how an action renders. Text and level are null together and
// an action needs a text. Every raise and clear writes the three fields through this module.

export type NoticeLevel = 'info' | 'warning' | 'error';

// 重新登录 on the session-expiry notice; 撤销并重试 on a 生成中断 notice (design D9).
export type NoticeAction = { readonly kind: 'relogin' } | { readonly kind: 'undo-retry' };

export interface NoticeSlice {
  readonly notice: string | null;
  readonly noticeLevel: NoticeLevel | null;
  readonly noticeAction: NoticeAction | null;
}

export const NO_NOTICE: NoticeSlice = Object.freeze({
  notice: null,
  noticeLevel: null,
  noticeAction: null,
});

export function raisedNotice(
  text: string,
  level: NoticeLevel,
  action: NoticeAction | null = null,
): NoticeSlice {
  return { notice: text, noticeLevel: level, noticeAction: action };
}

export const UNDO_RETRY: NoticeAction = Object.freeze({ kind: 'undo-retry' });

// The account-auth session-expiry notice, raised by autosave, the stored chat and an AI session.
export const SESSION_EXPIRED_NOTICE: NoticeSlice = Object.freeze(
  raisedNotice(SESSION_EXPIRED, 'warning', Object.freeze({ kind: 'relogin' })),
);
