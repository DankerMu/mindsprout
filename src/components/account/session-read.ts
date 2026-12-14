export interface SessionInfo {
  username: string;
  isAdmin: boolean;
}

// The one client read of the signed-in session: an ok answer is the session, anything else none.
export async function loadSession(): Promise<SessionInfo | undefined> {
  try {
    const response = await fetch('/api/auth/session');
    return response.ok ? ((await response.json()) as SessionInfo) : undefined;
  } catch {
    return undefined;
  }
}
