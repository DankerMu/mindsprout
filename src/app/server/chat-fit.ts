import type { chatHistoryForUser } from '@/app/server/account-services';
import type { Prepared, ResolvedAiService } from '@/app/server/ai-route';
import { chatTask } from '@/contexts/ai/application/chat-prompt';
import { calibration, fits, requestText } from '@/contexts/ai/application/context-budget';
import { GenerationError, generate } from '@/contexts/ai/application/generate';
import type { AiTask } from '@/contexts/ai/application/provider';
import { renderHistory } from '@/contexts/ai/application/render-history';
import { summaryTask } from '@/contexts/ai/application/summary-prompt';
import type { ChatRequest } from '@/contexts/ai/domain/chat-request';
import { logFailure } from '@/shared/failure-log';

type ChatHistory = ReturnType<typeof chatHistoryForUser>;
type ModelView = Awaited<ReturnType<ChatHistory['modelView']>>;

interface FitChatInput {
  body: ChatRequest;
  // The model's view and calibration pair, read once before the stream opened.
  view: ModelView;
  resolved: ResolvedAiService;
  signal: AbortSignal;
  history: Pick<ChatHistory, 'append'>;
}

const SUMMARY_FAILED: Prepared = { kind: 'refuse', code: 'summary-failed' };
const ABORTED: Prepared = { kind: 'aborted' };

// One Summary task over the view through generate(), which retries it once; the route adds no
// retry (spec ai-context-budget "A summary request is retried once and fails closed"). Returns the
// stored summary text, or the outcome that ends the stream. Nothing is stored after an abort.
async function summarise({ body, view, resolved, signal, history }: FitChatInput) {
  const { provider, providerId, model, log } = resolved.service;
  const task = summaryTask(view.summary, view.turns);
  let text = '';
  try {
    // Only text arrives from a task without tools; no await here (the idle timer runs).
    for await (const event of generate(provider, task, signal, {
      providerId,
      model,
      log,
      source: resolved.source,
    })) {
      if (event.type === 'text') text += event.delta;
    }
  } catch (error) {
    if (!(error instanceof GenerationError)) throw error;
    return SUMMARY_FAILED;
  }
  if (signal.aborted) return ABORTED;
  try {
    await history.append(body.mapId, { kind: 'summary', text });
  } catch (error) {
    // The stream is open: a failed insert is a refusal and one warn entry without content.
    logFailure('ai.chat.summary.store.failed', error, 'warn');
    return SUMMARY_FAILED;
  }
  return text;
}

// The chat fit procedure (spec ai-context-budget "A chat that does not fit is compacted in a fixed
// order"), run inside the stream before the chat provider call. Two passes, full notes then hidden
// notes, each: send the request with the remaining turns if it fits; otherwise, only when leaving
// the turns out fits, summarise and send the rebuilt request if it fits. A summary empties the
// turns, so one request asks for at most one summary, and the rebuild uses the text in hand.
export async function fitChat(input: FitChatInput): Promise<Prepared> {
  const { body, view, resolved } = input;
  const ratio = calibration(view.calibration);
  const fitting = (task: AiTask): boolean =>
    fits(requestText(task), ratio, resolved.service.contextTokens);
  let { summary, turns } = view;
  const build = (hideNotes: boolean, withTurns: boolean): AiTask =>
    chatTask({
      title: body.title,
      roots: body.roots,
      selectedIds: body.selectedIds,
      message: body.message,
      summary,
      messages: withTurns ? renderHistory(turns.map((turn) => ({ kind: 'turn', ...turn }))) : [],
      hideNotes,
    });
  for (const hideNotes of [false, true]) {
    const request = build(hideNotes, true);
    if (fitting(request)) return { kind: 'send', task: request };
    // Steps 2 and 4: a test request only, never sent.
    if (turns.length === 0 || !fitting(build(hideNotes, false))) continue;
    const summarised = await summarise(input);
    if (typeof summarised !== 'string') return summarised;
    summary = summarised;
    turns = [];
    const rebuilt = build(hideNotes, false);
    if (fitting(rebuilt)) return { kind: 'send', task: rebuilt };
  }
  return { kind: 'refuse', code: 'context-too-large' };
}
