import { describe, expect, it, vi } from 'vitest';
import { readBoundedBody } from './request-body';

function request(body: BodyInit): Request {
  return new Request('http://localhost/api/test', { method: 'POST', body });
}

describe('readBoundedBody', () => {
  it('decodes a UTF-8 body whose byte length equals the caller-selected limit', async () => {
    await expect(readBoundedBody(request('é'), 2)).resolves.toBe('é');
  });

  it('rejects a declared length above the caller-selected limit before body access', async () => {
    const input = request('abc');
    input.headers.set('content-length', '3');
    const bodyRead = vi.spyOn(input, 'body', 'get');

    const response = await readBoundedBody(input, 2);

    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(413);
    await expect((response as Response).json()).resolves.toEqual({ error: 'too-large' });
    expect(bodyRead).not.toHaveBeenCalled();
  });

  it('rejects actual bytes above the caller-selected limit', async () => {
    const response = await readBoundedBody(request('abc'), 2);

    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(413);
    await expect((response as Response).json()).resolves.toEqual({ error: 'too-large' });
  });

  it.each([
    [undefined, 'invalid-input'],
    ['invalid-map', 'invalid-map'],
  ] as const)('uses the caller-selected invalid-body error %s', async (error, expected) => {
    const response = await readBoundedBody(request(new Uint8Array([0xff])), 1, error);

    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(400);
    await expect((response as Response).json()).resolves.toEqual({ error: expected });
  });
});
