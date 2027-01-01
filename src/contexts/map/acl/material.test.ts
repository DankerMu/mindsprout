import { expect, it } from 'vitest';
import { readMaterialRequest } from '../../ai/infrastructure/material-request';
import { HttpAiSource } from '../infrastructure/ai/http-generate-source';

it('the server multipart reader accepts browser plans without normalizing line endings', async () => {
  const text = '\uFEFFa\r\nb\rc\nd';
  const root = { id: 'r', text: '', children: [] };
  const target = { scope: 'map' as const, targetId: 'r', title: '', roots: [root] };
  let received: Awaited<ReturnType<typeof readMaterialRequest>> | undefined;
  const source = new HttpAiSource(async (_url, init) => {
    received = await readMaterialRequest(new Request('http://localhost/', init));
    return Response.json(
      { error: 'conversion-busy' },
      { status: 503, headers: { 'cache-control': 'no-store' } },
    );
  }, 'session');
  await expect(
    source.planMaterial({ ...target, text }, new AbortController().signal),
  ).rejects.toMatchObject({ code: 'conversion-busy' });
  expect(received).toMatchObject({
    control: { ...target, phase: 'plan' },
    source: { kind: 'paste', text },
  });
});
