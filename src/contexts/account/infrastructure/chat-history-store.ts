import type { Sql } from 'postgres';
import type { ChatChanges, ChatEntry, ChatTurnStatus } from '../acl/map';

// What the chat route stores (design D7, D8): a finished turn with its calibration numbers, or the
// text of a summary.
type ChatAppend =
  | {
      kind: 'turn';
      userText: string;
      assistantText: string;
      changes: ChatChanges;
      status: ChatTurnStatus;
      inputTokens: number | null;
      estimatedTokens: number | null;
    }
  | { kind: 'summary'; text: string };

interface ChatTurnText {
  userText: string;
  assistantText: string;
  changes: ChatChanges;
}

// The model's view (spec chat-history): the latest summary text, the turns after it, and the
// calibration pair of the latest turn of the whole map that has both numbers (spec ai-context-budget).
interface ChatModelView {
  summary: string | null;
  turns: ChatTurnText[];
  calibration: { inputTokens: number; estimatedTokens: number } | null;
}

type TurnTextRow = Record<'user_text' | 'assistant_text', string> & { changes: ChatChanges };
type EntryRow = { id: string } & Record<'created_at', Date> &
  (({ kind: 'turn'; status: ChatTurnStatus } & TurnTextRow) | { kind: 'summary' });
type SummaryRow = { id: string } & Record<'assistant_text', string>;
type CalibrationRow = Record<'input_tokens' | 'estimated_tokens', number>;

function entry(row: EntryRow): ChatEntry {
  const createdAt = row.created_at.toISOString();
  if (row.kind === 'summary') return { id: row.id, kind: 'summary', createdAt };
  return {
    id: row.id,
    kind: 'turn',
    userText: row.user_text,
    assistantText: row.assistant_text,
    changes: row.changes,
    status: row.status,
    createdAt,
  };
}

function turnText(row: TurnTextRow): ChatTurnText {
  return { userText: row.user_text, assistantText: row.assistant_text, changes: row.changes };
}

export class PostgresChatHistoryStore {
  constructor(private readonly sql: Sql) {}

  forUser(userId: string) {
    return {
      append: (mapId: string, input: ChatAppend): Promise<void> =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          if (input.kind === 'summary') {
            await tx`
            insert into chat_turns (owner_id, map_id, kind, assistant_text)
            values (${userId}, ${mapId}, 'summary', ${input.text})
          `;
            return;
          }
          await tx`
          insert into chat_turns (owner_id, map_id, kind, user_text, assistant_text, changes,
            status, input_tokens, estimated_tokens)
          values (${userId}, ${mapId}, 'turn', ${input.userText}, ${input.assistantText},
            ${tx.json(input.changes)}, ${input.status}, ${input.inputTokens},
            ${input.estimatedTokens})
        `;
        }),
      list: (mapId: string): Promise<ChatEntry[]> =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          const rows = await tx<EntryRow[]>`
          select id, kind, user_text, assistant_text, changes, status, created_at from chat_turns
          where map_id = ${mapId} order by id
        `;
          return rows.map(entry);
        }),
      modelView: (mapId: string): Promise<ChatModelView> =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          const [summary] = await tx<SummaryRow[]>`
          select id, assistant_text from chat_turns
          where map_id = ${mapId} and kind = 'summary' order by id desc limit 1
        `;
          const turns = await tx<TurnTextRow[]>`
          select user_text, assistant_text, changes from chat_turns
          where map_id = ${mapId} and kind = 'turn' and id > ${summary?.id ?? 0} order by id
        `;
          const [pair] = await tx<CalibrationRow[]>`
          select input_tokens, estimated_tokens from chat_turns
          where map_id = ${mapId} and kind = 'turn'
            and input_tokens is not null and estimated_tokens is not null
          order by id desc limit 1
        `;
          return {
            summary: summary ? summary.assistant_text : null,
            turns: turns.map(turnText),
            calibration: pair
              ? { inputTokens: pair.input_tokens, estimatedTokens: pair.estimated_tokens }
              : null,
          };
        }),
      clear: (mapId: string): Promise<void> =>
        this.sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${userId}, true)`;
          await tx`delete from chat_turns where map_id = ${mapId}`;
        }),
    };
  }
}
