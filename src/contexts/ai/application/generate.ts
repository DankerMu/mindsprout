import {
  type ProviderErrorCode,
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../domain/errors';
import type { OpAssembler } from './op-assembler';
import type { AiEvent, AiTask, Provider } from './provider';

// Structurally the shared pino logger: one fields object, no message string. 4.1 passes `logger`.
export interface GenerationLog {
  info(fields: object): void;
}

interface GenerateOptions {
  providerId: string;
  model: string;
  log: GenerationLog;
  source?: 'platform' | 'user';
  timeoutMs?: number;
  // Generate, Grow and Import only. Called once on success, never for a discarded attempt.
  onTruncation?: (truncated: boolean) => void;
}

// The 120 s of both limits: `total` spans both attempts, `idle` the gap between adapter events.
const DEFAULT_TIMEOUT_MS = 120_000;

// Fixed diagnostics: never the provider's message, body, key or the topic (design D5).
const MESSAGES: Record<ProviderErrorCode, string> = {
  timeout: 'The generation exceeded its time limit',
  'provider-error': 'The AI provider request failed',
  'invalid-output': 'The AI provider returned unusable output',
  refused: 'The AI provider refused the topic',
};

// The only error `generate` throws. Deliberately carries no `cause`: the provider error may hold
// a response body or a key.
export class GenerationError extends Error {
  override readonly name = 'GenerationError';
  readonly code: ProviderErrorCode;

  constructor(code: ProviderErrorCode) {
    super(MESSAGES[code]);
    this.code = code;
  }
}

type Outcome = 'done' | 'aborted' | ProviderErrorCode;

// What generate yields: activity only proves that bytes arrive and stays here (design D3), after
// restarting an idle timer.
type GenerateEvent = Exclude<AiEvent, { type: 'activity' }>;

interface Tally {
  attempts: number;
  // Ops that reached the caller, for the log.
  ops: number;
  // Ops and text that reached the caller: a retry happens only while none did. usage and activity
  // never count as emitted.
  emitted: number;
  outcome: Outcome;
}

// One controller per generation, aborted by the caller's signal or by the timer, started once when
// the generation starts. `restart` re-arms an idle timer on an adapter event; starting the retry
// does not. `release` undoes both links and cancels the provider.
interface AbortLink {
  signal: AbortSignal;
  timedOut: () => boolean;
  restart: () => void;
  release: () => void;
}

function linkAbort(caller: AbortSignal, timeoutMs: number, limit: AiTask['limit']): AbortLink {
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => {
    controller.abort(caller.reason);
  };
  const fire = (): void => {
    timedOut = true;
    controller.abort(new DOMException(MESSAGES.timeout, 'TimeoutError'));
  };
  let timer = setTimeout(fire, timeoutMs);
  caller.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    // A no-op for a total timer and once aborted (fired, caller abort or released): a late event
    // can neither re-arm nor clear a timeout.
    restart: () => {
      if (limit === 'total' || controller.signal.aborted) return;
      clearTimeout(timer);
      timer = setTimeout(fire, timeoutMs);
    },
    release: () => {
      clearTimeout(timer);
      caller.removeEventListener('abort', onAbort);
      controller.abort();
    },
  };
}

function codeOf(error: unknown): ProviderErrorCode {
  const known =
    error instanceof ProviderTransportError ||
    error instanceof ProviderOutputError ||
    error instanceof ProviderRefusedError;
  return known ? error.code : 'provider-error';
}

// Classification order of design D5; the state decides abort and timeout, never the error type.
function classify(
  error: unknown,
  tally: Tally,
  caller: AbortSignal,
  link: AbortLink,
): 'aborted' | 'retry' | ProviderErrorCode {
  if (caller.aborted) return 'aborted';
  if (link.timedOut()) return 'timeout';
  const retryable = error instanceof ProviderTransportError || error instanceof ProviderOutputError;
  if (retryable && tally.emitted === 0 && tally.attempts === 1) return 'retry';
  return codeOf(error);
}

// Yields one event to the caller and counts it.
function* emit(event: GenerateEvent, tally: Tally): Generator<GenerateEvent, void, undefined> {
  if (event.type !== 'usage') tally.emitted += 1;
  if (event.type === 'op') tally.ops += 1;
  yield event;
}

// A retry gets a fresh capture even if an adapter never creates its assembler.
function trackAttempt(task: AiTask, report: GenerateOptions['onTruncation']) {
  let assembler: OpAssembler | undefined;
  const createAssembler: AiTask['createAssembler'] = (idFactory) => {
    assembler = task.createAssembler(idFactory);
    return assembler;
  };
  return {
    task: report === undefined ? task : { ...task, createAssembler },
    complete() {
      report?.(assembler?.truncated === true);
    },
  };
}

async function* runAttempts(
  provider: Provider,
  task: AiTask,
  signal: AbortSignal,
  link: AbortLink,
  tally: Tally,
  onTruncation: GenerateOptions['onTruncation'],
): AsyncGenerator<GenerateEvent, void, undefined> {
  for (;;) {
    tally.attempts += 1;
    const attempt = trackAttempt(task, onTruncation);
    // A collect attempt's text, held until the attempt ends normally; a failed one is dropped.
    const held: GenerateEvent[] = [];
    try {
      for await (const event of provider.streamEvents(attempt.task, link.signal)) {
        // On receipt: before activity is dropped and before collect text is held.
        link.restart();
        if (event.type === 'activity') continue;
        if (event.type === 'text' && task.text === 'collect') held.push(event);
        else yield* emit(event, tally);
      }
      // An abort or timeout during release routes through classify: no further text.
      for (const event of held) {
        link.signal.throwIfAborted();
        yield* emit(event, tally);
      }
      link.signal.throwIfAborted();
    } catch (error) {
      const verdict = classify(error, tally, signal, link);
      if (verdict === 'retry') continue;
      tally.outcome = verdict;
      if (verdict === 'aborted') return;
      throw new GenerationError(verdict);
    }
    tally.outcome = 'done';
    attempt.complete();
    return;
  }
}

// Wraps provider attempts with the D5 retry rule, the task's time limit, the caller's abort and
// one `ai.generate` log entry per exit. Returns normally on success and on client abort (the
// caller tells them apart by `signal.aborted`); throws GenerationError otherwise.
// Port precondition: a provider rejects promptly once its signal aborts, so no timer race here.
export async function* generate(
  provider: Provider,
  task: AiTask,
  signal: AbortSignal,
  options: GenerateOptions,
): AsyncGenerator<GenerateEvent, void, undefined> {
  const startedAt = Date.now();
  // Stays `aborted` for a pre-aborted request and for a consumer return() mid-stream.
  const tally: Tally = { attempts: 0, ops: 0, emitted: 0, outcome: 'aborted' };
  // A listener added to an already aborted signal never fires, so such a call never starts.
  const link = signal.aborted
    ? undefined
    : linkAbort(signal, options.timeoutMs ?? DEFAULT_TIMEOUT_MS, task.limit);
  try {
    if (link !== undefined)
      yield* runAttempts(provider, task, signal, link, tally, options.onTruncation);
  } finally {
    link?.release();
    options.log.info({
      event: 'ai.generate',
      mode: task.mode,
      source: options.source ?? 'platform',
      provider: options.providerId,
      model: options.model,
      attempts: tally.attempts,
      ops: tally.ops,
      durationMs: Date.now() - startedAt,
      outcome: tally.outcome,
    });
  }
}
