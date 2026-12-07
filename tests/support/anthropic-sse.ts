import type {
  BetaRawMessageStreamEvent,
  BetaTextCitation,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';

export const CITATION: BetaTextCitation = {
  type: 'char_location',
  cited_text: '主模型的话',
  document_index: 0,
  document_title: null,
  file_id: null,
  start_char_index: 0,
  end_char_index: 6,
};

export function textBlock(
  index: number,
  text: string,
  citation?: BetaTextCitation,
): BetaRawMessageStreamEvent[] {
  return [
    {
      type: 'content_block_start',
      index,
      content_block: { type: 'text', text: '', citations: null },
    },
    { type: 'content_block_delta', index, delta: { type: 'text_delta', text } },
    ...(citation === undefined
      ? []
      : [
          {
            type: 'content_block_delta',
            index,
            delta: { type: 'citations_delta', citation },
          } satisfies BetaRawMessageStreamEvent,
        ]),
    { type: 'content_block_stop', index },
  ];
}

export const COMPACTION = {
  type: 'compaction',
  content: '换模型后的摘要',
  encrypted_content: 'encrypted-compaction-466',
} as const;

export function compactionBlock(index: number): BetaRawMessageStreamEvent[] {
  return [
    {
      type: 'content_block_start',
      index,
      content_block: { type: 'compaction', content: null, encrypted_content: null },
    },
    {
      type: 'content_block_delta',
      index,
      delta: {
        type: 'compaction_delta',
        content: COMPACTION.content,
        encrypted_content: COMPACTION.encrypted_content,
      },
    },
    { type: 'content_block_stop', index },
  ];
}
