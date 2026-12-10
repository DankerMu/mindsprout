// One stored Chat turn as text (design D7): what the user sent and the model's reply text.
export interface ChatTurnText {
  userText: string;
  assistantText: string;
}

// The change summary of one Chat turn (spec ai-provider "Chat changes are counted once").
export interface ChangeCounts {
  added: number;
  updated: number;
  deleted: number;
  moved: number;
}

// One entry of the stored history a Chat request reads (spec ai-provider "Prior chat turns are
// rendered as messages"): a turn with its texts and counts, or the point where a summary condensed
// everything before it.
export type ChatHistoryItem =
  ({ kind: 'turn' } & ChatTurnText & { changes: ChangeCounts }) | { kind: 'summary' };
