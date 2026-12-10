import { z } from 'zod';
import type { GenerationCaps } from './generate-tool';

// The Import protocol (design D5): add_children is Generate's tool unchanged; set_title is the
// second tool, offered only in map scope, naming the primary root's new text.
export const SET_TITLE_TOOL_NAME = 'set_title';

// Strict: an unknown field or empty text is invalid output, never repaired.
export const setTitleToolInputSchema = z.strictObject({
  text: z.string().min(1),
});

// Import truncation bounds, counted from the target over new nodes only (design D5).
export const IMPORT_CAPS: Readonly<GenerationCaps> = { depth: 4, perParent: 10, total: 200 };
