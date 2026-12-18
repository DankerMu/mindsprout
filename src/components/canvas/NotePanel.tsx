import { useState, type Ref } from 'react';
import type { MindNode } from '../../contexts/map/domain/types';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';

interface NoteFieldProps {
  node: MindNode;
  onCommit: (note: string | null) => void;
  inputRef: Ref<HTMLTextAreaElement>;
  readOnly: boolean;
}

// The labelled note field: the draft stays local until the field loses focus, which commits a
// changed note and nothing for an unchanged one. Shared by the docked panel and, below 640 px, the
// note drawer (design D7, D13). The label takes back the body's weight, which the textarea
// inherits, and line height.
export function NoteField({ node, onCommit, inputRef, readOnly }: NoteFieldProps) {
  const [draft, setDraft] = useState({ source: node, value: node.note ?? '' });
  if (draft.source !== node) {
    setDraft({ source: node, value: node.note ?? '' });
  }

  return (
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
  );
}

// Docked beside the canvas at the same place and size as before the restyle: the notice overlay and
// the chat panel are laid out against this box.
export function NotePanel(props: NoteFieldProps) {
  return (
    <aside
      className="absolute top-16 right-4 z-5 max-h-[calc(100%-5rem)] w-70 max-w-[calc(100%-2rem)] overflow-auto rounded-lg border border-border bg-background p-3 text-foreground"
      aria-label="备注"
    >
      <NoteField {...props} />
    </aside>
  );
}
