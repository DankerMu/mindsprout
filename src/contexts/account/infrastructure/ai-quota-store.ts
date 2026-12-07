import type { Sql } from 'postgres';
import type { ConsumeAiQuota } from '../application/ai-quota';

export class PostgresAiQuotaStore {
  constructor(private readonly sql: Sql) {}

  readonly consumeAiQuota: ConsumeAiQuota = (userId, mode, limit, at) =>
    this.sql.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${userId}, true)`;
      await tx`select pg_advisory_xact_lock(hashtext(${`ai_usage:${userId}`}))`;
      const [usage] = await tx<[{ admitted: boolean }]>`
        select coalesce(sum(calls), 0) < ${limit} as admitted from ai_usage
        where user_id = ${userId} and day = (${at}::timestamptz at time zone 'Asia/Shanghai')::date
      `;
      if (!usage.admitted) return 'exceeded' as const;
      await tx`
        insert into ai_usage (user_id, day, mode, calls)
        values (${userId}, (${at}::timestamptz at time zone 'Asia/Shanghai')::date, ${mode}, 1)
        on conflict (user_id, day, mode) do update set calls = ai_usage.calls + 1
      `;
      return 'counted' as const;
    });
}
