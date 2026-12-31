import { MaterialError } from '../domain/errors';
import { generate, GenerationError } from './generate';
import { materialImportTask, type MaterialTask } from './import-prompt';
import { type MaterialInput, parseMaterialInput } from './material-input';
import { checkedSynthesisTask, type planMaterial } from './material-planner';
import type { AiEvent, Provider } from './provider';

interface Job {
  target: Parameters<typeof planMaterial>[0];
  source: Parameters<typeof planMaterial>[1];
  plan: ReturnType<typeof planMaterial>;
}

type Options = Pick<
  Parameters<typeof generate>[3],
  'providerId' | 'model' | 'source' | 'log' | 'onTruncation'
>;
type Notes = Extract<MaterialInput, { kind: 'synthesis' }>['notes'];

// All inputs belong to the same validated plan and provider snapshot. Only
// the final tree task can report truncation or emit events to the consumer.
export async function* executeMaterial(
  provider: Provider<MaterialTask>,
  { target, source, plan }: Job,
  signal: AbortSignal,
  options: Options,
) {
  if (plan.strategy === 'whole') {
    const task = materialImportTask(target, source);
    if (source.kind === 'paste') yield* generate(provider, task, signal, options);
    else yield* stagedTree(provider, task, signal, options);
    return;
  }

  const notes: Notes = [];
  const extraction = { ...options };
  delete extraction.onTruncation;
  for (const input of plan.chunks) {
    const task = materialImportTask(target, {
      kind: 'segment',
      input,
      onSegment: (note) => notes.push(note),
    });
    for await (const event of generate(provider, task, signal, extraction)) {
      if (event.type !== 'usage') throw new GenerationError('material-incomplete');
    }
    if (signal.aborted) return;
    if (notes.length !== input.segment) throw new GenerationError('material-incomplete');
  }

  const tree = synthesisTask(target, source, plan, notes);
  yield* stagedTree(provider, tree, signal, options);
}

async function* stagedTree(
  provider: Provider<MaterialTask>,
  task: MaterialTask,
  signal: AbortSignal,
  options: Options,
) {
  // Buffer outside generate so every staged op still prevents another billed attempt.
  const pending: Extract<AiEvent, { type: 'op' }>[] = [];
  let truncated = false;
  const stream = generate(provider, task, signal, {
    ...options,
    onTruncation: (value) => {
      truncated = value;
    },
  });
  for await (const event of stream) {
    if (event.type === 'text') throw new GenerationError('material-incomplete');
    if (event.type === 'op') pending.push(event);
    else yield event;
  }
  const cancelled = () => signal.aborted;
  if (cancelled()) return;
  if (!pending.some(({ op }) => op.op === 'add_children' && op.children.length > 0))
    throw new GenerationError('material-incomplete');
  // An interrupted consumer discards the prefix it received before stream completion.
  for (const event of pending) {
    yield event;
    if (cancelled()) return;
  }
  options.onTruncation?.(truncated);
}

function synthesisTask(
  target: Job['target'],
  source: Job['source'],
  plan: Extract<Job['plan'], { strategy: 'segmented' }>,
  notes: Notes,
) {
  const input = parseMaterialInput({ kind: 'synthesis', notes });
  if (input?.kind !== 'synthesis') throw new GenerationError('material-incomplete');
  const origin = source.kind === 'file' ? 'file' : { paste: source.text };
  try {
    return checkedSynthesisTask(target, { kind: 'synthesis', input, origin }, plan);
  } catch (error) {
    // Keep a stale outline or other assembly failure behind the same safe boundary.
    throw new GenerationError(MaterialError.codeOf(error) ?? 'material-incomplete');
  }
}
