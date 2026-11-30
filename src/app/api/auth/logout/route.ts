import { NextResponse } from 'next/server';
import { clearSessionCookie, requireJson, signOutRequest } from '@/app/server/account-services';
import { logFailure } from '@/shared/failure-log';

export async function POST(request: Request): Promise<Response> {
  const rejected = requireJson(request);
  if (rejected) return rejected;
  try {
    await signOutRequest(request);
    const response = new NextResponse(null, { status: 204 });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    logFailure('account.logout.failed', error);
    return Response.json({ error: 'internal' }, { status: 500 });
  }
}
