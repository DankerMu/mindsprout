import { NextResponse } from 'next/server';
import {
  readCredentials,
  registerAccount,
  requireJson,
  setSessionCookie,
} from '@/app/server/account-services';
import { AccountError } from '@/contexts/account/domain/account';
import { logFailure } from '@/shared/failure-log';

export async function POST(request: Request): Promise<Response> {
  const rejected = requireJson(request);
  if (rejected) return rejected;
  try {
    const credentials = await readCredentials(request);
    if (credentials instanceof Response) return credentials;
    const { user, token } = await registerAccount(credentials);
    const response = NextResponse.json(
      { username: user.username, isAdmin: user.isAdmin },
      { status: 201 },
    );
    setSessionCookie(response, token, user.username);
    return response;
  } catch (error) {
    if (error instanceof AccountError) {
      if (error.code === 'invalid-input') {
        return Response.json({ error: error.code }, { status: 400 });
      }
      if (error.code === 'username-taken') {
        return Response.json({ error: error.code }, { status: 409 });
      }
    }
    logFailure('account.register.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
