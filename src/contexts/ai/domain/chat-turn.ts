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
