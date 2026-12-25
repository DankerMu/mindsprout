import { z } from 'zod';
import { readAuthBody, requireJson, requirePasswordChange } from '@/app/server/account-services';
import { AccountError } from '@/contexts/account/domain/account';
import { logFailure } from '@/shared/failure-log';

const passwordInput = z.object({ currentPassword: z.string(), newPassword: z.string() });

export async function POST(request: Request): Promise<Response> {
  try {
    const change = await requirePasswordChange(request);
    if (change instanceof Response) return change;
    const unsupported = requireJson(request);
    if (unsupported) return unsupported;
    const body = await readAuthBody(request);
    if (body instanceof Response) return body;
    const input = passwordInput.safeParse(body);
    if (!input.success) throw new AccountError('invalid-input');
    await change(input.data);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof AccountError) {
      if (error.code === 'invalid-input')
        return Response.json({ error: error.code }, { status: 400 });
      if (error.code === 'invalid-credentials')
        return Response.json({ error: error.code }, { status: 403 });
    }
    logFailure('account.password.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
