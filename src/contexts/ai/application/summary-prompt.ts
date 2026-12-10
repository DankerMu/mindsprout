import type { ChatTurnText } from '../domain/chat-turn';
import { ProviderOutputError } from '../domain/errors';
import type { OpAssembler } from './op-assembler';
import type { AiTask } from './provider';

// One fixed instruction (design D8). Request text never enters it; the previous summary and the
// turns travel only in the user turn.
export const SUMMARY_SYSTEM_PROMPT = `You condense an earlier conversation about a mind map into a summary that later requests will read instead of the conversation.

Input:
- The user's message may open with \`此前的总结：\` followed by the summary of the conversation before these turns.
- \`对话：\` is followed by the turns in order; each turn is a \`用户：\` line with the user's message and a \`助手：\` line with the reply.

Rules:
- Keep every standing instruction the user gave, every preference they stated and every decision that was made.
- When a later turn changes an earlier instruction, preference or decision, keep only the later one.
- Your summary replaces the earlier summary: carry forward everything from it that still applies.
- Drop pleasantries such as greetings, thanks and small talk.
- Write in the language of the conversation.
- Reply with the summary text only.`;

const NO_TOOLS = 'summary task offers no tools';

// The Summary task offers no tools, so any tool call is invalid output.
function createNoToolAssembler(): OpAssembler {
  return {
    assemble() {
      throw new ProviderOutputError(NO_TOOLS);
    },
    accepted: 0,
    complete: false,
  };
}

function renderTurn(turn: ChatTurnText): string {
  return `用户：${turn.userText}\n助手：${turn.assistantText}`;
}

export function summaryTask(
  previousSummary: string | null,
  turns: readonly ChatTurnText[],
): AiTask {
  const previous = previousSummary === null ? '' : `此前的总结：\n${previousSummary}\n\n`;
  return {
    mode: 'summary',
    system: SUMMARY_SYSTEM_PROMPT,
    user: `${previous}对话：\n${turns.map(renderTurn).join('\n\n')}`,
    tools: [],
    createAssembler: createNoToolAssembler,
    maxTurns: 1,
    effort: 'low',
    subject: turns.map((turn) => turn.userText).join('\n'),
    aliases: [],
    text: 'collect',
    limit: 'idle',
  };
}
