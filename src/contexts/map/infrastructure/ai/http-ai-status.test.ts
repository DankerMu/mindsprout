import { describe, expect, it, vi } from 'vitest';
import { SESSION_BINDING_HEADER } from '@/shared/session-binding';
import { createEditorStore } from '../../application/editor-store/editor-store';
import { mapOf, node } from '../../../../../tests/support/map-domain';
import { HttpAiStatus } from './http-ai-status';

describe('AI configuration status', () => {
  it.each([
    ['QWxpY2U', true],
    ['', false],
  ] as const)('sends a bound GET even when the binding is %j', async (binding, available) => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ available }));
    await expect(new HttpAiStatus(binding, send).read()).resolves.toBe(available);
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0] ?? [];
    expect([url, init?.method, init?.body]).toEqual(['/api/ai/status', 'GET', undefined]);
    expect(new Headers(init?.headers).get(SESSION_BINDING_HEADER)).toBe(binding);
  });

  it.each([
    ['network error', undefined],
    ['500', new Response(null, { status: 500 })],
    ['401', new Response(null, { status: 401 })],
    ['unexpected 2xx', Response.json({ available: false }, { status: 201 })],
    ['invalid JSON', new Response('{')],
    ['no answer', Response.json({})],
    ['wrong type', Response.json({ available: 0 })],
    ['extra key', Response.json({ available: false, extra: true })],
  ] as const)('ignores %s without a notice or a retry', async (_, response) => {
    const send = vi.fn<typeof fetch>();
    if (response === undefined) send.mockRejectedValue(new Error('offline'));
    else send.mockResolvedValue(response);
    const store = createEditorStore({ aiStatus: new HttpAiStatus('bound', send) });
    store.getState().load(mapOf(node('r')));
    const opened = store.getState();
    await opened.checkAiStatus();
    await opened.checkAiStatus();
    expect(store.getState()).toBe(opened);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
