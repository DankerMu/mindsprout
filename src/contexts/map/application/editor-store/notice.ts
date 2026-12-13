import { SESSION_EXPIRED } from './generation-notice';

// The editor's notice (design D11): one string, a level set where it is raised, and at most one
// action as plain data; the view owns how an action renders. Text and level are null together and
// an action needs a text. Every raise and clear writes the three fields through this module.

export type NoticeLevel = 'info' | 'warning' | 'error';

// 重新登录 on the session-expiry notice; the only action so far.
export interface NoticeAction {
  readonly kind: 'relogin';
}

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

// The account-auth session-expiry notice, raised by autosave, the stored chat and an AI session.
export const SESSION_EXPIRED_NOTICE: NoticeSlice = Object.freeze(
  raisedNotice(SESSION_EXPIRED, 'warning', Object.freeze({ kind: 'relogin' })),
);
