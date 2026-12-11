import { describe, expect, it } from 'vitest';
import type { GenerateErrorCode, GenerateErrorSource } from '../../domain/errors';
import { chatNotice } from './chat-notice';

// Issue #578 and chat-panel "Chat notices use fixed texts": every expected value is copied in full from
// the spec, never assembled from the implementation's prefixes, bodies or suffixes.

// Declared here, not imported, so a code added to GenerateErrorCode fails to compile in this fixture.
type GenericChatErrorCode = Exclude<
  GenerateErrorCode,
  'ai-unavailable' | 'provider-settings-unavailable' | 'unauthenticated'
>;

interface Row {
  failed: string;
  interrupted: string;
  userFailed: string;
  userInterrupted: string;
}

const CHAT_FAILURES: Record<GenericChatErrorCode, Row> = {
  timeout: {
    failed: '对话失败：生成超时，请重试',
    interrupted: '对话中断：生成超时，请重试',
    userFailed: '对话失败：生成超时，请重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted: '对话中断：生成超时，请重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  // interrupted: "A failed chat keeps what arrived" / Failure after an edit, and Failure while the panel is closed.
  'provider-error': {
    failed: '对话失败：AI 服务出错，请稍后重试',
    interrupted: '对话中断：AI 服务出错，请稍后重试',
    userFailed: '对话失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '对话中断：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  // failed: "A rejected chat op rolls the turn back" (the session passes arrived = false there).
  'invalid-output': {
    failed: '对话失败：AI 返回的内容无法使用，请重试',
    interrupted: '对话中断：AI 返回的内容无法使用，请重试',
    userFailed:
      '对话失败：AI 返回的内容无法使用，请重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '对话中断：AI 返回的内容无法使用，请重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  // failed: "A failed chat keeps what arrived" / Failure with nothing arrived.
  refused: {
    failed: '对话失败：AI 拒绝了这个请求，请换个说法',
    interrupted: '对话中断：AI 拒绝了这个请求，请换个说法',
    userFailed:
      '对话失败：AI 拒绝了这个请求，请换个说法（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '对话中断：AI 拒绝了这个请求，请换个说法（使用的是你在设置页配置的模型，请检查设置）',
  },
  'context-too-large': {
    failed: '对话失败：导图太大，超出模型的上下文长度',
    interrupted: '对话中断：导图太大，超出模型的上下文长度',
    userFailed:
      '对话失败：导图太大，超出模型的上下文长度（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '对话中断：导图太大，超出模型的上下文长度（使用的是你在设置页配置的模型，请检查设置）',
  },
  'summary-failed': {
    failed: '对话失败：对话记录总结失败，请重试或清空对话',
    interrupted: '对话中断：对话记录总结失败，请重试或清空对话',
    userFailed:
      '对话失败：对话记录总结失败，请重试或清空对话（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '对话中断：对话记录总结失败，请重试或清空对话（使用的是你在设置页配置的模型，请检查设置）',
  },
  network: {
    failed: '对话失败：网络连接失败，请检查网络后重试',
    interrupted: '对话中断：网络连接失败，请检查网络后重试',
    userFailed:
      '对话失败：网络连接失败，请检查网络后重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '对话中断：网络连接失败，请检查网络后重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  // failed: "A failed chat keeps what arrived" / Request fails before the stream.
  'too-large': {
    failed: '对话失败：导图太大，无法发送给 AI',
    interrupted: '对话中断：导图太大，无法发送给 AI',
    userFailed: '对话失败：导图太大，无法发送给 AI（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '对话中断：导图太大，无法发送给 AI（使用的是你在设置页配置的模型，请检查设置）',
  },
  'not-found': {
    failed: '对话失败：导图不存在或已被删除',
    interrupted: '对话中断：导图不存在或已被删除',
    userFailed: '对话失败：导图不存在或已被删除（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted: '对话中断：导图不存在或已被删除（使用的是你在设置页配置的模型，请检查设置）',
  },
};

const ROWS = (Object.keys(CHAT_FAILURES) as GenericChatErrorCode[]).map((code) => ({
  code,
  ...CHAT_FAILURES[code],
}));

const FIXED_ANSWERS: { code: GenerateErrorCode; text: string }[] = [
  // "The panel shows when AI is unavailable" / Chat with AI unavailable.
  { code: 'ai-unavailable', text: '对话失败：AI 未配置' },
  {
    code: 'provider-settings-unavailable',
    text: '对话失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
  },
  { code: 'unauthenticated', text: '登录已过期，请在新标签页重新登录后继续编辑' },
];

const SOURCES: (GenerateErrorSource | undefined)[] = [undefined, 'platform', 'user'];

describe('chatNotice (spec "Chat notices use fixed texts")', () => {
  it('covers the nine codes of the spec table', () => {
    expect(ROWS).toHaveLength(9);
  });

  it.each(ROWS)('$code uses the arrival and source rules', (row) => {
    expect(chatNotice(row.code, false)).toBe(row.failed);
    expect(chatNotice(row.code, true)).toBe(row.interrupted);
    expect(chatNotice(row.code, false, 'platform')).toBe(row.failed);
    expect(chatNotice(row.code, true, 'platform')).toBe(row.interrupted);
    expect(chatNotice(row.code, false, 'user')).toBe(row.userFailed);
    expect(chatNotice(row.code, true, 'user')).toBe(row.userInterrupted);
  });

  it.each(FIXED_ANSWERS)('$code is a complete fixed notice', ({ code, text }) => {
    for (const source of SOURCES) {
      expect(chatNotice(code, false, source)).toBe(text);
      expect(chatNotice(code, true, source)).toBe(text);
    }
  });

  it('Context too large', () => {
    expect(chatNotice('context-too-large', false)).toBe('对话失败：导图太大，超出模型的上下文长度');
  });

  it('Summary failed', () => {
    expect(chatNotice('summary-failed', false)).toBe(
      '对话失败：对话记录总结失败，请重试或清空对话',
    );
  });

  it('Chat user provider error', () => {
    expect(chatNotice('provider-error', false, 'user')).toBe(
      '对话失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
    );
  });

  it('Map deleted elsewhere', () => {
    expect(chatNotice('not-found', false)).toBe('对话失败：导图不存在或已被删除');
  });
});
