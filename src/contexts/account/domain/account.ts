export type AccountErrorCode =
  'invalid-input' | 'username-taken' | 'invalid-credentials' | 'forbidden' | 'not-found';

export class AccountError extends Error {
  override readonly name = 'AccountError';
  readonly code: AccountErrorCode;

  constructor(code: AccountErrorCode) {
    super(code);
    this.code = code;
  }
}

export interface User {
  id: string;
  username: string;
  isAdmin: boolean;
  createdAt: string;
}

export interface Session {
  userId: string;
  expiresAt: string;
}

export interface PasswordChange {
  expectedPasswordHash: string;
  sessionToken: string;
  now: Date;
}

export interface UserRepository {
  // Only the configured name can become admin, atomically with insertion if no admin exists.
  // The repository assigns id and creation time. Exact duplicates throw username-taken.
  register(username: string, passwordHash: string): Promise<User>;
  findByUsername(username: string): Promise<{ user: User; passwordHash: string } | undefined>;
  // Oldest-created first; credentials never appear in the list.
  list(): Promise<User[]>;
  // Admin reset ends all target sessions. Self-service requires the verified hash and a live
  // session of that user, which it preserves. A failed check returns false without writes.
  replacePasswordAndEndSessions(
    userId: string,
    newHash: string,
    change?: PasswordChange,
  ): Promise<boolean>;
}

export interface SessionRepository {
  // Atomic credential check and insertion, serialized with password replacement/session deletion.
  // A changed hash or absent user returns false without inserting a session.
  createIfPasswordHashMatches(
    token: string,
    session: Session,
    expectedPasswordHash: string,
  ): Promise<boolean>;
  // Strict expiresAt > now, joined to an existing user; no sliding or expired-row deletion.
  resolve(token: string, now: Date): Promise<User | undefined>;
  delete(token: string): Promise<void>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  // Malformed stored hashes verify false.
  verify(password: string, stored: string): Promise<boolean>;
}

export interface TokenSource {
  // Production draws 32 random bytes, encoded base64url.
  sessionToken(): string;
  // Production draws 16 base64url characters.
  temporaryPassword(): string;
}

export interface Clock {
  now(): Date;
}
