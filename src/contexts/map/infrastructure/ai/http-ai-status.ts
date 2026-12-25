import { z } from 'zod';
import type { AiStatus } from '../../domain/generate-source';
import { readJson, sendBound } from '../persistence/http-request';

const statusSchema = z.strictObject({ available: z.boolean() });

// Use the map session binding but not the repository queue: a slow answer must not delay saves.
export class HttpAiStatus implements AiStatus {
  constructor(
    private readonly binding: string,
    private readonly send: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {}

  async read(): Promise<boolean> {
    const response = await sendBound(this.send, this.binding, '/api/ai/status', { method: 'GET' });
    if (response.status !== 200) throw new Error('AI status unavailable');
    return statusSchema.parse(await readJson(response, 'GET /api/ai/status')).available;
  }
}
