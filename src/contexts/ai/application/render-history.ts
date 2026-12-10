import type { ChangeCounts, ChatHistoryItem } from '../domain/chat-turn';
import type { AiTask } from './provider';

const countLine = ({ added, updated, deleted, moved }: ChangeCounts): string =>
  `[改动：新增 ${String(added)}，修改 ${String(updated)}，删除 ${String(deleted)}，移动 ${String(moved)}]`;

// The prior messages of a Chat request (spec ai-provider "Prior chat turns are rendered as
// messages"): for each turn after the latest summary, its user text, then its reply text with one
// count line. The count line keeps the assistant message non-empty, so roles always alternate.
// A turn's status is not rendered; tool calls and aliases are never replayed.
export function renderHistory(
  entries: readonly ChatHistoryItem[],
): NonNullable<AiTask['messages']> {
  const messages: { role: 'user' | 'assistant'; text: string }[] = [];
  for (const entry of entries) {
    if (entry.kind === 'summary') {
      messages.length = 0;
      continue;
    }
    const line = countLine(entry.changes);
    messages.push(
      { role: 'user', text: entry.userText },
      {
        role: 'assistant',
        text: entry.assistantText === '' ? line : `${entry.assistantText}\n${line}`,
      },
    );
  }
  return messages;
}
