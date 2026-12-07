export type ConsumeAiQuota = (
  userId: string,
  mode: 'generate' | 'grow',
  limit: number,
  at: Date,
) => Promise<'counted' | 'exceeded'>;
