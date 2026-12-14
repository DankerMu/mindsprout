import type { GenerateErrorCode, GenerateErrorSource } from '../../domain/errors';

// The single source of the editor's generation notices (design D9, spec topic-generation
// "Generation failure notices use fixed texts") and of the account-auth session-expiry notice, which the
// editor store re-exports for its autosave path.

export const SESSION_EXPIRED = '登录已过期，请在新标签页重新登录后继续编辑';

const FAILURE_TEXTS: Record<
  Exclude<
    GenerateErrorCode,
    | 'ai-unavailable'
    | 'provider-settings-unavailable'
    | 'too-large'
    | 'unauthenticated'
    | 'context-too-large'
    | 'summary-failed'
    | 'not-found'
  >,
  string
> = {
  timeout: '生成超时，请重试',
  'provider-error': 'AI 服务出错，请稍后重试',
  'invalid-output': 'AI 返回的内容无法使用，请重试',
  refused: 'AI 拒绝了这个主题，请换一个主题',
  network: '网络连接失败，请检查网络后重试',
};
// The prefix of a failure after the first op: the partial result stays as one undo step.
export const GENERATION_INTERRUPTED = '生成中断：';
export const USER_SOURCE_SUFFIX = '（使用的是你在设置页配置的模型，请检查设置）';

// `opsApplied` counts the source ops dispatched before the failure. `ai-unavailable` has no
// notice: its state is the store's aiUnavailable flag, and the form shows AI 未配置.
export function generationNotice(
  code: GenerateErrorCode,
  opsApplied: number,
  source?: GenerateErrorSource,
): string | null {
  if (code === 'ai-unavailable') return null;
  if (code === 'provider-settings-unavailable') {
    return '生成失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置';
  }
  if (code === 'unauthenticated') return SESSION_EXPIRED;
  // Grow-only: Generate never emits this code and has no too-large notice.
  if (code === 'too-large') return null;
  // Context-budget and chat codes: Generate never receives them, so they read as a provider error.
  const key =
    code === 'context-too-large' || code === 'summary-failed' || code === 'not-found'
      ? 'provider-error'
      : code;
  return `${opsApplied === 0 ? '生成失败：' : GENERATION_INTERRUPTED}${FAILURE_TEXTS[key]}${
    source === 'user' ? USER_SOURCE_SUFFIX : ''
  }`;
}
