import { admitAiRequest, streamTreeOps } from '@/app/server/ai-route';
import { MAX_MAP_BODY_BYTES } from '@/app/server/request-body';
import { growTask } from '@/contexts/ai/application/grow-prompt';
import { growRequestSchema } from '@/contexts/ai/domain/grow-request';
import { logFailure } from '@/shared/failure-log';

export async function POST(request: Request): Promise<Response> {
  try {
    const admitted = await admitAiRequest(request, {
      schema: growRequestSchema,
      maxBytes: MAX_MAP_BODY_BYTES,
      mode: 'grow',
    });
    if (admitted instanceof Response) return admitted;
    return streamTreeOps(
      admitted.resolved,
      growTask(admitted.body.action, admitted.body),
      request.signal,
    );
  } catch (error) {
    logFailure('ai.grow.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
