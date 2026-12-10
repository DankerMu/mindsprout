import { describe, expect, it, vi } from 'vitest';
import type { ChatTurnText } from '../domain/chat-turn';
import { ProviderOutputError } from '../domain/errors';
import { SUMMARY_SYSTEM_PROMPT, summaryTask } from './summary-prompt';

// Distinctive texts, so "the instruction contains none of them" cannot pass by accident.
const PREVIOUS = 'PrevSummary-以后都用英文回答';
const TURNS: readonly ChatTurnText[] = [
  { userText: 'UserOne-把第二层改成名词短语', assistantText: 'ReplyOne-已改为名词短语' },
  { userText: 'UserTwo-删掉示例分支', assistantText: 'ReplyTwo-已删除' },
];

describe('summaryTask user text (ai-provider "Summary user turn")', () => {
  it('carries only the turns when there is no previous summary', () => {
    expect(summaryTask(null, TURNS).user).toBe(
      '对话：\n用户：UserOne-把第二层改成名词短语\n助手：ReplyOne-已改为名词短语\n\n用户：UserTwo-删掉示例分支\n助手：ReplyTwo-已删除',
    );
  });

  it('opens with the previous summary when there is one', () => {
    expect(summaryTask(PREVIOUS, TURNS).user).toBe(
      '此前的总结：\nPrevSummary-以后都用英文回答\n\n对话：\n用户：UserOne-把第二层改成名词短语\n助手：ReplyOne-已改为名词短语\n\n用户：UserTwo-删掉示例分支\n助手：ReplyTwo-已删除',
    );
  });

  it('treats an empty previous summary as present', () => {
    expect(summaryTask('', [{ userText: 'U', assistantText: 'R' }]).user).toBe(
      '此前的总结：\n\n\n对话：\n用户：U\n助手：R',
    );
  });

  it('still renders the reply line of a turn with no reply text', () => {
    expect(summaryTask(null, [{ userText: 'U', assistantText: '' }]).user).toBe(
      '对话：\n用户：U\n助手：',
    );
  });
});

describe('summaryTask fields', () => {
  it('has no tools, collects text, uses the idle limit, one low-effort turn', () => {
    const { createAssembler, ...fields } = summaryTask(PREVIOUS, TURNS);

    expect(typeof createAssembler).toBe('function');
    expect(fields).toStrictEqual({
      mode: 'summary',
      system: SUMMARY_SYSTEM_PROMPT,
      user: '此前的总结：\nPrevSummary-以后都用英文回答\n\n对话：\n用户：UserOne-把第二层改成名词短语\n助手：ReplyOne-已改为名词短语\n\n用户：UserTwo-删掉示例分支\n助手：ReplyTwo-已删除',
      tools: [],
      maxTurns: 1,
      effort: 'low',
      subject: 'UserOne-把第二层改成名词短语\nUserTwo-删掉示例分支',
      aliases: [],
      text: 'collect',
      limit: 'idle',
    });
  });

  it('creates an assembler that accepts no tool call', () => {
    const idFactory = vi.fn(() => 'unused-id');
    const assembler = summaryTask(null, TURNS).createAssembler(idFactory);

    expect(assembler.accepted).toBe(0);
    expect(assembler.complete).toBe(false);
    expect(() => assembler.assemble({ name: 'add_children', input: {} })).toThrow(
      ProviderOutputError,
    );
    expect(assembler.accepted).toBe(0);
    expect(idFactory).not.toHaveBeenCalled();
  });
});

describe('Summary instruction (ai-provider "Summary instruction content")', () => {
  it('asks to keep standing instructions, preferences and decisions and to drop pleasantries', () => {
    for (const anchor of [
      'Keep every standing instruction the user gave, every preference they stated and every decision that was made.',
      'Drop pleasantries such as greetings, thanks and small talk.',
      'When a later turn changes an earlier instruction, preference or decision, keep only the later one.',
      'Your summary replaces the earlier summary: carry forward everything from it that still applies.',
      'Write in the language of the conversation.',
      'Reply with the summary text only.',
    ]) {
      expect(SUMMARY_SYSTEM_PROMPT).toContain(anchor);
    }
  });

  it('is the same fixed text for every request and contains no request text', () => {
    const withPrevious = summaryTask(PREVIOUS, TURNS);
    const without = summaryTask(null, [{ userText: 'Other', assistantText: 'Text' }]);

    expect(withPrevious.system).toBe(SUMMARY_SYSTEM_PROMPT);
    expect(without.system).toBe(SUMMARY_SYSTEM_PROMPT);
    for (const text of [PREVIOUS, ...TURNS.flatMap((t) => [t.userText, t.assistantText])]) {
      expect(SUMMARY_SYSTEM_PROMPT).not.toContain(text);
    }
  });
});
