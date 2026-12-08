import { z } from 'zod';
import { admitAiRequest, streamTreeOps } from '@/app/server/ai-route';
import { MAX_JSON_BODY_BYTES } from '@/app/server/request-body';
import { generateTask } from '@/contexts/ai/application/generate-prompt';
import { logFailure } from '@/shared/failure-log';

// The limit counts UTF-16 code units on the raw string, so it is `length`, not zod's `max`
// (which counts code points past the limit). The topic reaches `generate` untrimmed.
const generateBody = z.strictObject({
  topic: z.string().refine((topic) => topic.length <= 200 && topic.trim() !== ''),
  rootId: z.string().min(1),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const admitted = await admitAiRequest(request, {
      schema: generateBody,
      maxBytes: MAX_JSON_BODY_BYTES,
      mode: 'generate',
    });
    if (admitted instanceof Response) return admitted;
    return streamTreeOps(
      admitted.resolved,
      generateTask(admitted.body.topic, admitted.body.rootId),
      request.signal,
    );
  } catch (error) {
    logFailure('ai.generate.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
