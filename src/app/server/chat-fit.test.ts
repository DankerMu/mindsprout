import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GenerationLog } from '@/contexts/ai/application/generate';
import type { AiEvent, Provider } from '@/contexts/ai/application/provider';
import {
  candidate,
  chatService,
  contextFor,
  LONG_TURNS,
  SUMMARY,
  VALID,
} from '../../../tests/support/chat-route';
import { fitChat } from './chat-fit';

// The fit procedure's edges that the route tests do not reach through the mock adapter; the fit
// order and the summary outcomes are tested through the route (route-fit, route-summary).
const info = vi.fn();
const append = vi.fn();
const LONG_VIEW = { summary: null, turns: LONG_TURNS, calibration: null };
// Only the request rebuilt with the mock's summary fits.
const BOUND = contextFor(candidate(VALID, SUMMARY, [], false));

function resolvedWith(provider: Provider, log: GenerationLog = { info }) {
  const { service } = chatService(info, undefined, BOUND);
  return {
    kind: 'service' as const,
    service: { ...service, provider, log },
    source: 'platform' as const,
  };
}

// A provider that yields the events and then runs `after` before ending its stream.
function providerOf(events: AiEvent[], after: () => void = () => undefined) {
  const streamEvents = vi.fn(async function* () {
    await Promise.resolve();
    yield* events;
    after();
  });
  const provider: Provider = { streamEvents };
  return { provider, streamEvents };
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('fitChat', () => {
  it('A stored summary with no turns after it is never summarised again: refused at once', async () => {
    const { provider, streamEvents } = providerOf([{ type: 'text', delta: SUMMARY }]);
    const view = { summary: '旧摘要'.repeat(100), turns: [], calibration: null };

    const prepared = await fitChat({
      body: VALID,
      view,
      resolved: resolvedWith(provider),
      signal: new AbortController().signal,
      history: { append },
    });

    expect(prepared).toEqual({ kind: 'refuse', code: 'context-too-large' });
    expect(streamEvents).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled();
  });

  it('A client abort as the summary ends: aborted, the collected text dropped, nothing stored', async () => {
    const browser = new AbortController();
    const { provider, streamEvents } = providerOf([{ type: 'text', delta: SUMMARY }], () => {
      browser.abort();
    });

    const prepared = await fitChat({
      body: VALID,
      view: LONG_VIEW,
      resolved: resolvedWith(provider),
      signal: browser.signal,
      history: { append },
    });

    expect(prepared).toEqual({ kind: 'aborted' });
    expect(streamEvents).toHaveBeenCalledOnce();
    expect(append).not.toHaveBeenCalled();
  });

  it('A failure that is not a GenerationError propagates', async () => {
    const failure = new Error('log sink down');
    const { provider, streamEvents } = providerOf([{ type: 'text', delta: SUMMARY }]);
    const log = {
      info: () => {
        throw failure;
      },
    };

    await expect(
      fitChat({
        body: VALID,
        view: LONG_VIEW,
        resolved: resolvedWith(provider, log),
        signal: new AbortController().signal,
        history: { append },
      }),
    ).rejects.toBe(failure);
    expect(streamEvents).toHaveBeenCalledOnce();
    expect(append).not.toHaveBeenCalled();
  });
});
