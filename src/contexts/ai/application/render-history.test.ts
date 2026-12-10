import { describe, expect, it } from 'vitest';
import type { ChangeCounts, ChatHistoryItem } from '../domain/chat-turn';
import { renderHistory } from './render-history';

const ZERO: ChangeCounts = { added: 0, updated: 0, deleted: 0, moved: 0 };
const SUMMARY: ChatHistoryItem = { kind: 'summary' };

const turn = (
  userText: string,
  assistantText: string,
  changes: ChangeCounts = ZERO,
): ChatHistoryItem => ({ kind: 'turn', userText, assistantText, changes });

// A stored entry carries more than renderHistory reads (status, ids); it passes structurally.
const storedTurn = (status: 'completed' | 'stopped' | 'failed'): ChatHistoryItem => {
  const entry = {
    kind: 'turn' as const,
    status,
    userText: 'U',
    assistantText: 'R',
    changes: { added: 1, updated: 0, deleted: 0, moved: 0 },
  };
  return entry;
};

describe('renderHistory', () => {
  it('renders only the turns after the summary (spec "History rendering")', () => {
    const history = [
      turn('U0', 'R0', { added: 7, updated: 0, deleted: 0, moved: 0 }),
      SUMMARY,
      turn('U1', 'R1', { added: 2, updated: 0, deleted: 0, moved: 0 }),
      turn('U2', 'R2'),
    ];
    expect(renderHistory(history)).toEqual([
      { role: 'user', text: 'U1' },
      { role: 'assistant', text: 'R1\n[改动：新增 2，修改 0，删除 0，移动 0]' },
      { role: 'user', text: 'U2' },
      { role: 'assistant', text: 'R2\n[改动：新增 0，修改 0，删除 0，移动 0]' },
    ]);
  });

  it('renders every turn when there is no summary (spec "History without a summary")', () => {
    expect(renderHistory([turn('U1', 'R1')])).toEqual([
      { role: 'user', text: 'U1' },
      { role: 'assistant', text: 'R1\n[改动：新增 0，修改 0，删除 0，移动 0]' },
    ]);
  });

  it('states each of the four counts in its own place', () => {
    const history = [turn('U', 'R', { added: 1, updated: 2, deleted: 3, moved: 4 })];
    expect(renderHistory(history)[1]).toEqual({
      role: 'assistant',
      text: 'R\n[改动：新增 1，修改 2，删除 3，移动 4]',
    });
  });

  it('alternates six messages for three turns, one with empty reply text (spec "Prior message roles alternate")', () => {
    const history = [SUMMARY, turn('U1', 'R1'), turn('U2', ''), turn('U3', 'R3')];
    const messages = renderHistory(history);
    expect(messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(messages[3]).toEqual({
      role: 'assistant',
      text: '[改动：新增 0，修改 0，删除 0，移动 0]',
    });
  });

  it('replays no tool call, tool name or alias (spec "No tool calls replayed")', () => {
    const history = [turn('U1', 'R1', { added: 3, updated: 1, deleted: 1, moved: 1 })];
    const text = renderHistory(history)
      .map((message) => message.text)
      .join('\n');
    for (const forbidden of ['add_children', 'update_node', 'delete_node', 'move_node']) {
      expect(text).not.toContain(forbidden);
    }
    expect(text).not.toMatch(/n\d/);
  });

  it('renders stopped and failed turns exactly as completed ones', () => {
    const completed = renderHistory([storedTurn('completed')]);
    expect(completed).toEqual([
      { role: 'user', text: 'U' },
      { role: 'assistant', text: 'R\n[改动：新增 1，修改 0，删除 0，移动 0]' },
    ]);
    expect(renderHistory([storedTurn('stopped')])).toEqual(completed);
    expect(renderHistory([storedTurn('failed')])).toEqual(completed);
  });

  it('renders no message for no history, a summary alone, or a summary after every turn', () => {
    expect(renderHistory([])).toEqual([]);
    expect(renderHistory([SUMMARY])).toEqual([]);
    expect(renderHistory([turn('U1', 'R1'), SUMMARY])).toEqual([]);
  });

  it('starts after the later of two summaries', () => {
    const history = [SUMMARY, turn('U1', 'R1'), SUMMARY, turn('U2', 'R2')];
    expect(renderHistory(history)).toEqual([
      { role: 'user', text: 'U2' },
      { role: 'assistant', text: 'R2\n[改动：新增 0，修改 0，删除 0，移动 0]' },
    ]);
  });
});
