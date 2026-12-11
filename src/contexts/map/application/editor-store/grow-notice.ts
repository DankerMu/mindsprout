import type { GenerateErrorCode, GenerateErrorSource } from '../../domain/errors';
import { SESSION_EXPIRED, USER_SOURCE_SUFFIX } from './generation-notice';

// Fixed Grow notices (design D9, node-grow "Grow failure notices use fixed texts"). Only the six
// generic codes vary with the number of applied ops and the provider source.

export const GROW_KEEP_ALL = '精简完成：没有可精简的内容';

type GenericGrowErrorCode = Exclude<
  GenerateErrorCode,
  | 'ai-unavailable'
  | 'provider-settings-unavailable'
  | 'unauthenticated'
  | 'context-too-large'
  | 'summary-failed'
  | 'not-found'
>;

const FAILURE_TEXTS: Record<GenericGrowErrorCode, string> = {
  timeout: '生成超时，请重试',
  'provider-error': 'AI 服务出错，请稍后重试',
  'invalid-output': 'AI 返回的内容无法使用，请重试',
  refused: 'AI 拒绝了这个请求，请换一个节点',
  network: '网络连接失败，请检查网络后重试',
  'too-large': '导图太大，无法发送给 AI',
};

export function growNotice(
  code: GenerateErrorCode,
  opsApplied: number,
  source?: GenerateErrorSource,
): string {
  if (code === 'ai-unavailable') return '生长失败：AI 未配置';
  if (code === 'provider-settings-unavailable') {
    return '生长失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置';
  }
  if (code === 'unauthenticated') return SESSION_EXPIRED;
  // Context-budget and chat codes: Grow never receives them, so they read as a provider error.
  const key =
    code === 'context-too-large' || code === 'summary-failed' || code === 'not-found'
      ? 'provider-error'
      : code;
  return `${opsApplied === 0 ? '生长失败：' : '生长中断：'}${FAILURE_TEXTS[key]}${
    source === 'user' ? USER_SOURCE_SUFFIX : ''
  }`;
}
