import { admitAiRequest, streamAiEvents } from '@/app/server/ai-route';
import { MAX_MAP_BODY_BYTES } from '@/app/server/request-body';
import { importTask } from '@/contexts/ai/application/import-prompt';
import { importRequestSchema } from '@/contexts/ai/domain/import-request';
import { logFailure } from '@/shared/failure-log';

export async function POST(request: Request): Promise<Response> {
  try {
    const admitted = await admitAiRequest(request, {
      schema: importRequestSchema,
      maxBytes: MAX_MAP_BODY_BYTES,
    });
    if (admitted instanceof Response) return admitted;
    return streamAiEvents(admitted.resolved, importTask(admitted.body), request.signal, {
      fit: true,
    });
  } catch (error) {
    logFailure('ai.import.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
