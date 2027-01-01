import {
  MaterialError,
  type MaterialErrorCode,
  type ProviderErrorCode,
  ProviderOutputError,
  ProviderRefusedError,
  ProviderTransportError,
} from '../domain/errors';
import type { MaterialTask } from './import-prompt';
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
  // Only the confirmed material path opts in. Ordinary JSON Import has the original error set.
  material?: true;
  // Generate, Grow and Import only. Called once on success, never for a discarded attempt.
  onTruncation?: (truncated: boolean) => void;
}

// The 120 s of both limits: `total` spans both attempts, `idle` the gap between adapter events.
const DEFAULT_TIMEOUT_MS = 120_000;

// Fixed diagnostics: never the provider's message, body, key or the topic (design D5).
type GenerationErrorCode = ProviderErrorCode | MaterialErrorCode;
const MESSAGES: Record<GenerationErrorCode, string> = {
  timeout: 'The generation exceeded its time limit',
  'provider-error': 'The AI provider request failed',
  'invalid-output': 'The AI provider returned unusable output',
  refused: 'The AI provider refused the topic',
  'vision-unavailable': 'The selected model cannot process images',
  'material-incomplete': 'The model did not cover the complete material',
  'material-too-large': 'The material exceeds the model context limit',
};

// The only error `generate` throws. Deliberately carries no `cause`: the provider error may hold
// a response body or a key.
export class GenerationError extends Error {
  override readonly name = 'GenerationError';
  readonly code: GenerationErrorCode;

  constructor(code: GenerationErrorCode) {
    super(MESSAGES[code]);
    this.code = code;
  }
}

type Outcome = 'done' | 'aborted' | GenerationErrorCode;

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

// Never copy a public code from a thrown value, even on a known provider class.
function codeOf(error: unknown): ProviderErrorCode {
  if (error instanceof ProviderOutputError) return 'invalid-output';
  if (error instanceof ProviderRefusedError) return 'refused';
  return 'provider-error';
}

// Classification order of design D5; the state decides abort and timeout, never the error type.
function classify(
  error: unknown,
  tally: Tally,
  caller: AbortSignal,
  link: AbortLink,
  material: boolean,
): 'aborted' | 'retry' | GenerationErrorCode {
  if (caller.aborted) return 'aborted';
  if (link.timedOut()) return 'timeout';
  const failure = material ? MaterialError.codeOf(error) : undefined;
  if (failure !== undefined) return failure;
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
function trackAttempt<T extends AiTask | MaterialTask>(
  task: T,
  report: GenerateOptions['onTruncation'],
  material: boolean,
) {
  let assembler: OpAssembler | undefined;
  const createAssembler: AiTask['createAssembler'] = (idFactory) => {
    assembler = task.createAssembler(idFactory);
    return assembler;
  };
  return {
    task: report === undefined && !material ? task : { ...task, createAssembler },
    complete() {
      if (material) assembler?.publish?.();
      report?.(assembler?.truncated === true);
    },
  };
}

async function* runAttempts<T extends AiTask | MaterialTask>(
  provider: Provider<T>,
  task: T,
  signal: AbortSignal,
  link: AbortLink,
  tally: Tally,
  onTruncation: GenerateOptions['onTruncation'],
  material: boolean,
): AsyncGenerator<GenerateEvent, void, undefined> {
  for (;;) {
    tally.attempts += 1;
    const attempt = trackAttempt(task, onTruncation, material);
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
      const verdict = classify(error, tally, signal, link, material);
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
export async function* generate<T extends AiTask | MaterialTask>(
  provider: Provider<T>,
  task: T,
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
    const material =
      task.mode === 'import' && (options.material === true || typeof task.user !== 'string');
    if (link !== undefined)
      yield* runAttempts(provider, task, signal, link, tally, options.onTruncation, material);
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
