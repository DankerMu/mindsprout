import { useState, type Ref } from 'react';
import type { MindNode } from '../../contexts/map/domain/types';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';

// Docked beside the canvas at the same place and size as before the restyle: the notice overlay and
// the chat panel are laid out against this box. The label takes back the body's weight, which the
// textarea inherits, and line height.
export function NotePanel({
  node,
  onCommit,
  inputRef,
  readOnly,
}: {
  node: MindNode;
  onCommit: (note: string | null) => void;
  inputRef: Ref<HTMLTextAreaElement>;
  readOnly: boolean;
}) {
  const [draft, setDraft] = useState({ source: node, value: node.note ?? '' });
  if (draft.source !== node) {
    setDraft({ source: node, value: node.note ?? '' });
  }

  return (
    <aside
      className="absolute top-16 right-4 z-5 max-h-[calc(100%-5rem)] w-70 max-w-[calc(100%-2rem)] overflow-auto rounded-lg border border-border bg-background p-3 text-foreground"
      aria-label="备注"
    >
      <Label className="flex-col items-stretch font-normal leading-normal">
        节点备注
        <Textarea
          ref={inputRef}
          className="min-h-40 resize-y text-sm leading-normal"
          value={draft.value}
          readOnly={readOnly}
          onChange={(event) => {
            setDraft({ source: node, value: event.target.value });
          }}
          onBlur={() => {
            if (draft.value === (node.note ?? '')) return;
            onCommit(draft.value === '' ? null : draft.value);
          }}
        />
      </Label>
    </aside>
  );
}
