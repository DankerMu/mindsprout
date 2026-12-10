import { chatHistoryForUser } from '@/app/server/account-services';
import { admitAiRequest, streamAiEvents } from '@/app/server/ai-route';
import { fitChat } from '@/app/server/chat-fit';
import { storeTurnAtEnd } from '@/app/server/chat-turn';
import { MAX_MAP_BODY_BYTES } from '@/app/server/request-body';
import { chatRequestSchema } from '@/contexts/ai/domain/chat-request';
import { logFailure } from '@/shared/failure-log';

// Task 9.2: after provider resolution the route reads the map's model view once, before the stream
// opens, so a failed read is a 500 with no provider call. Task 9.3: inside the stream the fit
// procedure (chat-fit.ts) chooses the request from that view, summarising at most once, or ends
// the stream with context-too-large or summary-failed. When the stream ends the turn is appended
// to the same history (chat-turn.ts); the stored map is only read for the ownership check.
export async function POST(request: Request): Promise<Response> {
  try {
    const admitted = await admitAiRequest(request, {
      schema: chatRequestSchema,
      maxBytes: MAX_MAP_BODY_BYTES,
      mapId: (body) => body.mapId,
    });
    if (admitted instanceof Response) return admitted;
    const { body, resolved, userId } = admitted;
    const history = chatHistoryForUser(userId);
    const view = await history.modelView(body.mapId);
    const { signal } = request;
    const prepare = () => fitChat({ body, view, resolved, signal, history });
    const onEnd = storeTurnAtEnd({ history, mapId: body.mapId, message: body.message });
    return streamAiEvents(resolved, prepare, signal, { onEnd });
  } catch (error) {
    logFailure('ai.chat.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
