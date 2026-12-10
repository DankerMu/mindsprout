import { EnvConfigError } from './env';
import { logger } from './logger';

// The one failure diagnostic for API route catches and the startup env check (decision 0042).
// Allow-list only: the message, stack, cause and any other property may carry secrets or user
// input, so none of them is logged. `warn` is for a failure the request recovers from, such as a
// chat turn that could not be stored once its stream was open (design D7).
export function logFailure(event: string, error: unknown, level: 'error' | 'warn' = 'error'): void {
  const errorName = error instanceof Error ? error.name : typeof error;
  const envFields = error instanceof EnvConfigError ? error.fields : undefined;
  logger[level]({ event, errorName, ...(envFields ? { envFields } : {}) });
}
