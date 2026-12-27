import type { Sql } from 'postgres';

export function assertDevelopmentDatabaseSetup(): void;
export function setupDatabase(options: { databaseUrl: string }): Promise<void>;
export function withApplicationRoleLock(
  databaseUrl: string,
  work: (sql: Sql) => Promise<void>,
): Promise<void>;
