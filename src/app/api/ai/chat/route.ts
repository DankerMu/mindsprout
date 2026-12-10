import { admitAiRequest, streamAiEvents } from '@/app/server/ai-route';
import { MAX_MAP_BODY_BYTES } from '@/app/server/request-body';
import { chatTask } from '@/contexts/ai/application/chat-prompt';
import { chatRequestSchema } from '@/contexts/ai/domain/chat-request';
import { logFailure } from '@/shared/failure-log';

// Task 9.1: one turn with no prior messages and no summary; nothing is read from or written to
// the chat history, and the stored map is only read for the ownership check.
export async function POST(request: Request): Promise<Response> {
  try {
    const admitted = await admitAiRequest(request, {
      schema: chatRequestSchema,
      maxBytes: MAX_MAP_BODY_BYTES,
      mapId: (body) => body.mapId,
    });
    if (admitted instanceof Response) return admitted;
    const { title, roots, selectedIds, message } = admitted.body;
    const task = chatTask({
      title,
      roots,
      selectedIds,
      message,
      summary: null,
      messages: [],
      hideNotes: false,
    });
    return streamAiEvents(admitted.resolved, task, request.signal);
  } catch (error) {
    logFailure('ai.chat.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
