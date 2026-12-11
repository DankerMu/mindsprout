import { describe, expect, it } from 'vitest';
import type { GenerateErrorCode, GenerateErrorSource } from '../../domain/errors';
import { importNotice } from './import-notice';

// Issue #549 and text-import "Import failure notices use fixed texts": every expected value is copied in
// full from the spec, never assembled from the implementation's prefixes, bodies or suffixes.

const IMPORT_FAILURES: {
  code: GenerateErrorCode;
  failed: string;
  interrupted: string;
  userFailed: string;
  userInterrupted: string;
}[] = [
  {
    code: 'timeout',
    failed: '导入失败：生成超时，请重试',
    interrupted: '导入中断：生成超时，请重试',
    userFailed: '导入失败：生成超时，请重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted: '导入中断：生成超时，请重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'provider-error',
    failed: '导入失败：AI 服务出错，请稍后重试',
    interrupted: '导入中断：AI 服务出错，请稍后重试',
    userFailed: '导入失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '导入中断：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'invalid-output',
    failed: '导入失败：AI 返回的内容无法使用，请重试',
    interrupted: '导入中断：AI 返回的内容无法使用，请重试',
    userFailed:
      '导入失败：AI 返回的内容无法使用，请重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '导入中断：AI 返回的内容无法使用，请重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'refused',
    failed: '导入失败：AI 拒绝了这段文本，请换一段文本',
    interrupted: '导入中断：AI 拒绝了这段文本，请换一段文本',
    userFailed:
      '导入失败：AI 拒绝了这段文本，请换一段文本（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '导入中断：AI 拒绝了这段文本，请换一段文本（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'context-too-large',
    failed: '导入失败：文本太长，超出模型的上下文长度',
    interrupted: '导入中断：文本太长，超出模型的上下文长度',
    userFailed:
      '导入失败：文本太长，超出模型的上下文长度（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '导入中断：文本太长，超出模型的上下文长度（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'network',
    failed: '导入失败：网络连接失败，请检查网络后重试',
    interrupted: '导入中断：网络连接失败，请检查网络后重试',
    userFailed:
      '导入失败：网络连接失败，请检查网络后重试（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '导入中断：网络连接失败，请检查网络后重试（使用的是你在设置页配置的模型，请检查设置）',
  },
  {
    code: 'too-large',
    failed: '导入失败：文本太大，无法发送给 AI',
    interrupted: '导入中断：文本太大，无法发送给 AI',
    userFailed: '导入失败：文本太大，无法发送给 AI（使用的是你在设置页配置的模型，请检查设置）',
    userInterrupted:
      '导入中断：文本太大，无法发送给 AI（使用的是你在设置页配置的模型，请检查设置）',
  },
];

const FIXED_ANSWERS: { code: GenerateErrorCode; text: string }[] = [
  { code: 'ai-unavailable', text: '导入失败：AI 未配置' },
  {
    code: 'provider-settings-unavailable',
    text: '导入失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置',
  },
  {
    code: 'unauthenticated',
    text: '登录已过期，请在新标签页重新登录后继续编辑',
  },
];

const SOURCES: (GenerateErrorSource | undefined)[] = [undefined, 'platform', 'user'];

describe('importNotice (spec "Import failure notices use fixed texts")', () => {
  it.each(IMPORT_FAILURES)('$code uses the op count and source rules', (row) => {
    expect(importNotice(row.code, 0)).toBe(row.failed);
    expect(importNotice(row.code, 1)).toBe(row.interrupted);
    expect(importNotice(row.code, 5)).toBe(row.interrupted);
    expect(importNotice(row.code, 0, 'platform')).toBe(row.failed);
    expect(importNotice(row.code, 2, 'platform')).toBe(row.interrupted);
    expect(importNotice(row.code, 0, 'user')).toBe(row.userFailed);
    expect(importNotice(row.code, 2, 'user')).toBe(row.userInterrupted);
  });

  it.each(FIXED_ANSWERS)('$code is a complete fixed notice', ({ code, text }) => {
    for (const source of SOURCES) {
      expect(importNotice(code, 0, source)).toBe(text);
      expect(importNotice(code, 2, source)).toBe(text);
    }
  });
});

describe('importNotice for codes Import cannot receive', () => {
  it.each(['summary-failed', 'not-found'] as const)(
    '%s falls back to the provider-error notice',
    (code) => {
      expect(importNotice(code, 0)).toBe('导入失败：AI 服务出错，请稍后重试');
      expect(importNotice(code, 2)).toBe('导入中断：AI 服务出错，请稍后重试');
      expect(importNotice(code, 0, 'user')).toBe(
        '导入失败：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
      );
      expect(importNotice(code, 2, 'user')).toBe(
        '导入中断：AI 服务出错，请稍后重试（使用的是你在设置页配置的模型，请检查设置）',
      );
    },
  );
});
