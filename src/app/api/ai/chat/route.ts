import { chatHistoryForUser } from '@/app/server/account-services';
import { admitAiRequest, streamAiEvents } from '@/app/server/ai-route';
import { storeTurnAtEnd } from '@/app/server/chat-turn';
import { MAX_MAP_BODY_BYTES } from '@/app/server/request-body';
import { chatTask } from '@/contexts/ai/application/chat-prompt';
import { renderHistory } from '@/contexts/ai/application/render-history';
import { chatRequestSchema } from '@/contexts/ai/domain/chat-request';
import { logFailure } from '@/shared/failure-log';

// Task 9.2: after provider resolution the route reads the map's model view once, before the stream
// opens, so a failed read is a 500 with no provider call. The latest summary opens the user message
// and the turns after it are the prior messages. When the stream ends the turn is appended to the
// same history (chat-turn.ts); the stored map is only read for the ownership check.
export async function POST(request: Request): Promise<Response> {
  try {
    const admitted = await admitAiRequest(request, {
      schema: chatRequestSchema,
      maxBytes: MAX_MAP_BODY_BYTES,
      mapId: (body) => body.mapId,
    });
    if (admitted instanceof Response) return admitted;
    const { mapId, title, roots, selectedIds, message } = admitted.body;
    const history = chatHistoryForUser(admitted.userId);
    const view = await history.modelView(mapId);
    const task = chatTask({
      title,
      roots,
      selectedIds,
      message,
      summary: view.summary,
      messages: renderHistory(view.turns.map((turn) => ({ kind: 'turn' as const, ...turn }))),
      hideNotes: false,
    });
    const onEnd = storeTurnAtEnd({ history, mapId, message, task });
    return streamAiEvents(admitted.resolved, task, request.signal, { onEnd });
  } catch (error) {
    logFailure('ai.chat.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
