import type { GenerateErrorCode, GenerateErrorSource } from '../../domain/errors';
import { SESSION_EXPIRED, USER_SOURCE_SUFFIX } from './generation-notice';

// Fixed Chat notices (design D11, chat-panel "Chat notices use fixed texts"). Chat receives all nine
// generic codes, so the table is total and has no fallback. `arrived` is true once any text or op
// arrived: a text-only reply applies no op yet still reads as interrupted.

type GenericChatErrorCode = Exclude<
  GenerateErrorCode,
  'ai-unavailable' | 'provider-settings-unavailable' | 'unauthenticated'
>;

const FAILURE_TEXTS: Record<GenericChatErrorCode, string> = {
  timeout: '生成超时，请重试',
  'provider-error': 'AI 服务出错，请稍后重试',
  'invalid-output': 'AI 返回的内容无法使用，请重试',
  refused: 'AI 拒绝了这个请求，请换个说法',
  'context-too-large': '导图太大，超出模型的上下文长度',
  'summary-failed': '对话记录总结失败，请重试或清空对话',
  network: '网络连接失败，请检查网络后重试',
  'too-large': '导图太大，无法发送给 AI',
  'not-found': '导图不存在或已被删除',
};

export function chatNotice(
  code: GenerateErrorCode,
  arrived: boolean,
  source?: GenerateErrorSource,
): string {
  if (code === 'ai-unavailable') return '对话失败：AI 未配置';
  if (code === 'provider-settings-unavailable') {
    return '对话失败：自定义模型配置无法使用，请到设置页重新填写 Key 或清除配置';
  }
  if (code === 'unauthenticated') return SESSION_EXPIRED;
  return `${arrived ? '对话中断：' : '对话失败：'}${FAILURE_TEXTS[code]}${
    source === 'user' ? USER_SOURCE_SUFFIX : ''
  }`;
}
