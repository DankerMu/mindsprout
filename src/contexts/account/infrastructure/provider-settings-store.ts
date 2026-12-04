import type { Sql } from 'postgres';
import type { ProviderSettings, ProviderSettingsRepository } from '../domain/provider-settings';

interface ProviderSettingsRow
  extends Record<'base_url', string>, Record<'encrypted_key', string | null> {
  protocol: ProviderSettings['protocol'];
  model: string;
}

function providerSettings(row: ProviderSettingsRow): ProviderSettings {
  return {
    protocol: row.protocol,
    baseUrl: row.base_url,
    encryptedKey: row.encrypted_key,
    model: row.model,
  };
}

export class PostgresProviderSettingsStore {
  constructor(private readonly sql: Sql) {}

  forUser(userId: string): ProviderSettingsRepository {
    return {
      get: () =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          const [row] = await tx<ProviderSettingsRow[]>`
            select protocol, base_url, encrypted_key, model from user_providers
            where user_id = ${userId}
          `;
          return row ? providerSettings(row) : undefined;
        }),
      save: (mutation: (current: ProviderSettings | undefined) => ProviderSettings) =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          await tx`select pg_advisory_xact_lock(hashtext(${`user_providers:${userId}`}))`;
          const [row] = await tx<ProviderSettingsRow[]>`
            select protocol, base_url, encrypted_key, model from user_providers
            where user_id = ${userId} for update
          `;
          const next = mutation(row ? providerSettings(row) : undefined);
          const [saved] = await tx<[ProviderSettingsRow]>`
            insert into user_providers (user_id, protocol, base_url, encrypted_key, model)
            values (${userId}, ${next.protocol}, ${next.baseUrl}, ${next.encryptedKey}, ${next.model})
            on conflict (user_id) do update
            set protocol = excluded.protocol, base_url = excluded.base_url,
              encrypted_key = excluded.encrypted_key, model = excluded.model, updated_at = now()
            returning protocol, base_url, encrypted_key, model
          `;
          return providerSettings(saved);
        }),
      clear: () =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          await tx`select pg_advisory_xact_lock(hashtext(${`user_providers:${userId}`}))`;
          await tx`delete from user_providers where user_id = ${userId}`;
        }),
    };
  }
}
