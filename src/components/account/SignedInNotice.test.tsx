import { act, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { failOnConsoleNoise } from '../../../tests/support/canvas';
import { heldResult } from '../../../tests/support/map-library';
import { SignedInNotice } from './SignedInNotice';

// Spec page-states "Signed-in visitor on a public form" (design D12, fixture #668 Revision 1):
// with a valid session the line `已登录为 <username>` and the link 进入导图库 to `/`; with no
// binding cookie no read at all; with no session, an ended one or a failed read, nothing.

failOnConsoleNoise();

const BINDING = 'mindsprout_session_binding';

function setBinding() {
  document.cookie = `${BINDING}=YWxpY2U; Path=/`;
}

let fetch: ReturnType<typeof vi.fn<typeof globalThis.fetch>>;

beforeEach(() => {
  fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
});

afterEach(() => {
  document.cookie = `${BINDING}=; Path=/; Max-Age=0`;
  vi.unstubAllGlobals();
});

it('shows the line and the library link once the session read answers', async () => {
  setBinding();
  const response = heldResult<Response>();
  fetch.mockReturnValue(response.promise);
  const view = render(
    <StrictMode>
      <SignedInNotice />
    </StrictMode>,
  );
  expect(view.container.innerHTML).toBe('');
  await act(async () => {
    response.resolve(Response.json({ username: 'alice', isAdmin: false }));
    await response.promise;
  });

  expect(screen.getByText('已登录为 alice', { exact: true }).textContent).toBe('已登录为 alice');
  const link = screen.getByRole('link', { name: '进入导图库' });
  expect(link.getAttribute('href')).toBe('/');
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/auth/session');
});

it('reads nothing and shows nothing without the binding cookie', async () => {
  const view = render(<SignedInNotice />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(fetch).not.toHaveBeenCalled();
  expect(view.container.innerHTML).toBe('');
});

it.each([
  ['a 401', () => Promise.resolve(Response.json({ error: 'unauthenticated' }, { status: 401 }))],
  ['a 500', () => Promise.resolve(new Response('', { status: 500 }))],
  ['a non-JSON answer', () => Promise.resolve(new Response('<html>', { status: 200 }))],
  ['a failed request', () => Promise.reject(new TypeError('network down'))],
])('shows nothing after %s', async (_, answer) => {
  setBinding();
  fetch.mockImplementation(answer);
  const view = render(<SignedInNotice />);
  // One macrotask lets every pending microtask of the read settle.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/auth/session');
  expect(view.container.innerHTML).toBe('');
});
