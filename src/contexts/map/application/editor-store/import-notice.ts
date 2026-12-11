import type { GenerateErrorCode, GenerateErrorSource } from '../../domain/errors';
import { SESSION_EXPIRED, USER_SOURCE_SUFFIX } from './generation-notice';

// Fixed Import notices (design D11, text-import "Import failure notices use fixed texts"). Only the seven
// generic codes vary with the number of applied ops and the provider source.

type GenericImportErrorCode = Exclude<
  GenerateErrorCode,
  | 'ai-unavailable'
  | 'provider-settings-unavailable'
  | 'unauthenticated'
  | 'summary-failed'
  | 'not-found'
>;

const FAILURE_TEXTS: Record<GenericImportErrorCode, string> = {
  timeout: '生成超时，请重试',
  'provider-error': 'AI 服务出错，请稍后重试',
  'invalid-output': 'AI 返回的内容无法使用，请重试',
  refused: 'AI 拒绝了这段文本，请换一段文本',
  'context-too-large': '文本太长，超出模型的上下文长度',
  network: '网络连接失败，请检查网络后重试',
  'too-large': '文本太大，无法发送给 AI',
};

export function importNotice(
  code: GenerateErrorCode,
  opsApplied: number,
  source?: GenerateErrorSource,
): string {
  if (code === 'ai-unavailable') return '导入失败：AI 未配置';
  if (code === 'provider-settings-unavailable') {
    return '导入失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置';
  }
  if (code === 'unauthenticated') return SESSION_EXPIRED;
  // Import never receives the summary or chat code, so they read as a provider error.
  const key = code === 'summary-failed' || code === 'not-found' ? 'provider-error' : code;
  return `${opsApplied === 0 ? '导入失败：' : '导入中断：'}${FAILURE_TEXTS[key]}${
    source === 'user' ? USER_SOURCE_SUFFIX : ''
  }`;
}
