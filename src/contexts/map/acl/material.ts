import {
  encodeMaterialControl,
  materialControlSchema,
  materialPlanSchema,
  multipartLimits,
  projectMaterialRun,
} from '../../ai/application/material-control';
import {
  materialCallLimit,
  materialLimits,
  materialFileFormat,
} from '../../ai/application/material-input';
import { GenerateError, MaterialRequestError } from '../domain/errors';
import type { MaterialInput, MaterialPlan } from '../domain/generate-source';
import type { MindNode } from '../domain/types';

interface Outline {
  id: string;
  text: string;
  children: Outline[];
}

// Grow, JSON Import and material planning all send the same private-field-free forest.
// Project iteratively so a deep target still reaches the canonical control encoder.
export function outlineOf(roots: readonly MindNode[]) {
  const forest: Outline[] = [];
  const pending = [{ nodes: roots, out: forest }];
  const seen = new Set<MindNode>();
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { nodes, out } = next;
    for (const node of nodes) {
      if (seen.has(node)) throw new MaterialRequestError('invalid-material');
      seen.add(node);
      const children: Outline[] = [];
      out.push({ id: node.id, text: node.text, children });
      pending.push({ nodes: node.children, out: children });
    }
  }
  return forest;
}

function pasteSource(text: string) {
  const data = new Blob([text]);
  if (data.size > materialLimits.paste) throw new MaterialRequestError('material-too-large');
  if (!text.trim() || /[\0\p{Surrogate}]/u.test(text))
    throw new MaterialRequestError('invalid-material');
  return { data, format: 'paste' as const, part: 'name="text"' };
}
function selectedSource(input: MaterialInput) {
  if (typeof input.text === 'string' && !('file' in input)) return pasteSource(input.text);
  if ('text' in input || !(input.file instanceof File) || !input.file.size)
    throw new MaterialRequestError('invalid-material');
  if (input.file.size > materialLimits.file) throw new MaterialRequestError('material-too-large');
  const format = materialFileFormat(input.file.name);
  if (!format) throw new MaterialRequestError('unsupported-material');
  // Conversion needs just the extension. Keep local names out of the request.
  return { data: input.file, format, part: 'name="file"; filename="source.' + format + '"' };
}

function matchesContent({ format, pages, visuals, bytes, textBytes }: MaterialPlan['source']) {
  if (format === 'paste') return pages === 0 && textBytes === bytes;
  if (format === 'md' || format === 'txt') {
    return pages === 0 && textBytes > 0 && (textBytes === bytes || textBytes === bytes - 3);
  }
  return pages > 0 && (visuals > 0 || textBytes > 0);
}

function validRange(source: MaterialPlan['source']) {
  return (
    source.textBytes <= 2 * 1_048_576 &&
    source.visuals <= source.pages &&
    source.pages <= 100 &&
    matchesContent(source)
  );
}

function matchesBudget(plan: MaterialPlan) {
  const { strategy, segments, maxCalls, binding, destination } = plan;
  if (!binding.trim() || !destination.model.trim()) return false;
  if (destination.origin !== null && !/:\d+$/u.test(destination.origin)) return false;
  if (strategy === 'whole') return segments === 1 && maxCalls === materialCallLimit(0);
  return segments <= materialLimits.segments && maxCalls === materialCallLimit(segments);
}

function project(observed: Parameters<typeof projectMaterialRun>[0], plan: MaterialPlan) {
  try {
    projectMaterialRun(observed, plan);
  } catch (error) {
    throw new MaterialRequestError(
      'material-too-large',
      error instanceof Error && 'limit' in error ? 'control' : undefined,
    );
  }
}

export function prepareMaterial(input: MaterialInput) {
  const { scope, targetId, title, roots } = input;
  const { data, format, part } = selectedSource(input);
  const control = materialControlSchema.safeParse({
    phase: 'plan',
    scope,
    targetId,
    title,
    roots: outlineOf(roots),
  }).data;
  if (!control) throw new MaterialRequestError('invalid-material');
  const encoded = encodeMaterialControl(control);
  if (encoded.byteLength > multipartLimits.control)
    throw new MaterialRequestError('material-too-large', 'control');
  // Native FormData strings rewrite newlines. Blob parts keep the exact bytes and a
  // fixed-width random delimiter keeps the projected run framing byte-for-byte sized.
  const boundary = 'mindsprout-' + crypto.randomUUID();
  const start = '--' + boundary + '\r\nContent-Disposition: form-data; ';
  const body = new Blob([
    start + 'name="control"\r\n\r\n',
    encoded,
    '\r\n' + start + part + '\r\n\r\n',
    data,
    '\r\n--' + boundary + '--\r\n',
  ]);
  const observed = { control, controlBytes: encoded.byteLength, bodyBytes: body.size };
  function disclose(value: unknown): MaterialPlan {
    const plan = materialPlanSchema.safeParse(value).data;
    if (
      plan?.scope !== scope ||
      plan.targetId !== targetId ||
      plan.source.bytes !== data.size ||
      plan.source.format !== format ||
      !validRange(plan.source) ||
      !matchesBudget(plan)
    )
      throw new GenerateError('provider-error');
    project(observed, plan);
    return plan;
  }
  return {
    body,
    maxPlanBytes: multipartLimits.control,
    contentType: 'multipart/form-data; boundary=' + boundary,
    disclose,
  };
}
