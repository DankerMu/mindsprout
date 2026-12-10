import type { chatHistoryForUser } from '@/app/server/account-services';
import type { StreamEnd } from '@/app/server/ai-route';
import { estimateTokens, requestText } from '@/contexts/ai/application/context-budget';
import { countChanges } from '@/contexts/ai/application/count-changes';
import type { AiTask } from '@/contexts/ai/application/provider';
import { logFailure } from '@/shared/failure-log';

interface StoreTurnInput {
  history: Pick<ReturnType<typeof chatHistoryForUser>, 'append'>;
  mapId: string;
  message: string;
  // The request sent to the chat provider; the stored estimate is of this request.
  task: Pick<AiTask, 'system' | 'messages' | 'user'>;
}

type TurnStatus = 'completed' | 'stopped' | 'failed';

// The storing rule (spec ai-chat-api "A chat turn is stored when its stream ends"): done is always
// completed; a disconnect or an error stores a turn only if a text or op frame was sent. usage is
// never framed, so it counts as nothing sent.
function statusOf({ outcome, text, ops }: StreamEnd): TurnStatus | undefined {
  if (outcome === 'done') return 'completed';
  if (text === '' && ops.length === 0) return undefined;
  return outcome === 'aborted' ? 'stopped' : 'failed';
}

// The end hook of a chat stream: appends at most one `turn` row with the request's estimate
// (ratio 1) and the first reported input tokens (spec ai-context-budget "Each chat turn records its
// estimate and reported usage"). It never rejects: the stream is open, so a failure is one `warn`
// entry without content and the terminal frame still follows (design D7).
export function storeTurnAtEnd({
  history,
  mapId,
  message,
  task,
}: StoreTurnInput): (end: StreamEnd) => Promise<void> {
  return async (end) => {
    try {
      const status = statusOf(end);
      if (status === undefined) return;
      await history.append(mapId, {
        kind: 'turn',
        userText: message,
        assistantText: end.text,
        changes: countChanges(end.ops),
        status,
        inputTokens: end.inputTokens,
        estimatedTokens: estimateTokens(requestText(task)),
      });
    } catch (error) {
      logFailure('ai.chat.store.failed', error, 'warn');
    }
  };
}
