import { describe, expect, it } from 'vitest';
import type { GenerateErrorCode, GenerateErrorSource } from '../../domain/errors';
import { GROW_KEEP_ALL, growNotice } from './grow-notice';

// Issue #465 and node-grow "Grow notices use fixed texts": every expected value is copied in
// full from the spec, never assembled from the implementation's prefixes, bodies or suffixes.

const GENERIC_FAILURES: {
  code: GenerateErrorCode;
  failed: string;
  interrupted: string;
  userFailed: string;
  userInterrupted: string;
}[] = [
  {
    code: 'timeout',
    failed: '生长失败：生成超时，请重试',
    interrupted: '生长中断：生成超时，请重试',
    userFailed: '生长失败：生成超时，请重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted: '生长中断：生成超时，请重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'provider-error',
    failed: '生长失败：AI 服务出错，请稍后重试',
    interrupted: '生长中断：AI 服务出错，请稍后重试',
    userFailed: '生长失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '生长中断：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'invalid-output',
    failed: '生长失败：AI 返回的内容无法使用，请重试',
    interrupted: '生长中断：AI 返回的内容无法使用，请重试',
    userFailed:
      '生长失败：AI 返回的内容无法使用，请重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '生长中断：AI 返回的内容无法使用，请重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'refused',
    failed: '生长失败：AI 拒绝了这个请求，请换一个节点',
    interrupted: '生长中断：AI 拒绝了这个请求，请换一个节点',
    userFailed:
      '生长失败：AI 拒绝了这个请求，请换一个节点（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '生长中断：AI 拒绝了这个请求，请换一个节点（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'network',
    failed: '生长失败：网络连接失败，请检查网络后重试',
    interrupted: '生长中断：网络连接失败，请检查网络后重试',
    userFailed:
      '生长失败：网络连接失败，请检查网络后重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '生长中断：网络连接失败，请检查网络后重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'too-large',
    failed: '生长失败：导图太大，无法发送给 AI',
    interrupted: '生长中断：导图太大，无法发送给 AI',
    userFailed: '生长失败：导图太大，无法发送给 AI（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '生长中断：导图太大，无法发送给 AI（使用的是你在设置页配置的模型，请检查设置）',
  },
];

const FIXED_ANSWERS: { code: GenerateErrorCode; text: string }[] = [
  { code: 'ai-unavailable', text: '生长失败：AI 未配置' },
  {
    code: 'provider-settings-unavailable',
    text: '生长失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
  },
  {
    code: 'quota-exceeded',
    text: '今日平台 AI 次数已用完，请明天再试，或到设置页配置自己的模型',
  },
  {
    code: 'unauthenticated',
    text: '登录已过期，请在新标签页重新登录后继续编辑',
  },
];

const SOURCES: (GenerateErrorSource | undefined)[] = [undefined, 'platform', 'user'];

describe('growNotice (spec "Grow notices use fixed texts")', () => {
  it.each(GENERIC_FAILURES)('$code uses the op count and source rules', (row) => {
    expect(growNotice(row.code, 0)).toBe(row.failed);
    expect(growNotice(row.code, 2)).toBe(row.interrupted);
    expect(growNotice(row.code, 0, 'platform')).toBe(row.failed);
    expect(growNotice(row.code, 2, 'platform')).toBe(row.interrupted);
    expect(growNotice(row.code, 0, 'user')).toBe(row.userFailed);
    expect(growNotice(row.code, 2, 'user')).toBe(row.userInterrupted);
  });

  it.each(FIXED_ANSWERS)('$code is a complete fixed notice', ({ code, text }) => {
    for (const source of SOURCES) {
      expect(growNotice(code, 0, source)).toBe(text);
      expect(growNotice(code, 2, source)).toBe(text);
    }
  });
});

describe('growNotice for codes Grow cannot receive (task 8.6)', () => {
  it.each(['context-too-large', 'summary-failed'] as const)(
    '%s falls back to the provider-error notice',
    (code) => {
      expect(growNotice(code, 0)).toBe('生长失败：AI 服务出错，请稍后重试');
      expect(growNotice(code, 2)).toBe('生长中断：AI 服务出错，请稍后重试');
      expect(growNotice(code, 0, 'user')).toBe(
        '生长失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
      );
    },
  );
});

describe('GROW_KEEP_ALL (spec "Condense that keeps everything changes nothing")', () => {
  it('is the exact keep-all text without a failure prefix or provider suffix', () => {
    expect(GROW_KEEP_ALL).toBe('精简完成：没有可精简的内容');
  });
});
