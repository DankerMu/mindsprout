import type { CalibrationPair } from '../domain/chat-turn';
import type { MaterialTask } from './import-prompt';
import type { AiTask } from './provider';

// The share of the context length a request may occupy; the rest is left for output (design D8).
const FIT_SHARE = 0.8;
// Material admission counts each started tile, independent of the image's encoded size.
const TILE_PIXELS = 512;
const TOKENS_PER_TILE = 1024;
// The calibration ratio's range (spec ai-context-budget "Chat occupancy is calibrated by the map's
// last reported usage").
const MIN_RATIO = 0.25;
const MAX_RATIO = 4;
// Per UTF-16 code unit: an ASCII unit (< 0x80) counts a third, every other unit one and a half.
const ASCII_LIMIT = 0x80;
const ASCII_DIVISOR = 3;
const NON_ASCII_WEIGHT = 1.5;

// Spec ai-context-budget "Occupancy is estimated from the request text": counts code units, so a
// surrogate pair counts twice, and rounds up once over the sum. The caller passes the whole request
// text (instruction, prior messages, user message) in one call, without the tool definitions.
export function estimateTokens(text: string): number {
  let ascii = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) < ASCII_LIMIT) ascii += 1;
  }
  return Math.ceil((text.length - ascii) * NON_ASCII_WEIGHT + ascii / ASCII_DIVISOR);
}

const positive = (n: number): boolean => Number.isFinite(n) && n > 0;

// The ratio of reported input tokens to the estimate, clamped (design D8). Without a pair, or with
// a number that is not a positive finite value, it is 1: a 0/0 ratio would refuse the map forever.
export function calibration(pair: CalibrationPair | null): number {
  if (pair === null || !positive(pair.inputTokens) || !positive(pair.estimatedTokens)) return 1;
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, pair.inputTokens / pair.estimatedTokens));
}

// Spec ai-context-budget "A request fits within four fifths of the context length": the occupancy
// rounds up and the bound rounds down, so a request never takes more than the share.
function withinBudget(occupancy: number, contextTokens: number): boolean {
  return Math.ceil(occupancy) <= Math.floor(contextTokens * FIT_SHARE);
}

export function fits(text: string, ratio: number, contextTokens: number): boolean {
  return withinBudget(estimateTokens(text) * ratio, contextTokens);
}

// The builder includes the outline and part markers in the text blocks. Count them once,
// without separators, Chat history or calibration.
export function fitsMaterial(
  task: Pick<MaterialTask, 'system' | 'user'>,
  contextTokens: number,
): boolean {
  const text = [task.system];
  let imageTokens = 0;
  for (const block of task.user) {
    if (block.kind === 'text') text.push(block.text);
    else {
      const columns = Math.ceil(block.width / TILE_PIXELS);
      const rows = Math.ceil(block.height / TILE_PIXELS);
      imageTokens += TOKENS_PER_TILE * columns * rows;
    }
  }
  return withinBudget(estimateTokens(text.join('')) + imageTokens, contextTokens);
}

// The whole text a task sends to the model, for one estimate (spec ai-context-budget "Occupancy is
// estimated from the request text"): instruction, prior messages, user message; never the tools.
// Joined without a separator: each part travels in its own wire field, so a separator would inflate.
export function requestText(task: Pick<AiTask, 'system' | 'messages' | 'user'>): string {
  return [task.system, ...(task.messages ?? []).map((message) => message.text), task.user].join('');
}
