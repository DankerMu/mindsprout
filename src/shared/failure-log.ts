import { EnvConfigError } from './env';
import { logger } from './logger';

// The one failure diagnostic for API route catches and the startup env check (decision 0042).
// Allow-list only: the message, stack, cause and any other property may carry secrets or user
// input, so none of them is logged.
export function logFailure(event: string, error: unknown): void {
  const errorName = error instanceof Error ? error.name : typeof error;
  const envFields = error instanceof EnvConfigError ? error.fields : undefined;
  logger.error({ event, errorName, ...(envFields ? { envFields } : {}) });
}
