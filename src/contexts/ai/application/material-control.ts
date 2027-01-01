import { z } from 'zod';
import { importOutlineSchema } from '../domain/import-request';
import { materialFileFormats } from './material-input';

function origin(value: string) {
  if (!/^https?:\/\/[^\s/@?#\\]+$/u.test(value)) return false;
  return URL.canParse(value);
}
const model = z.string().min(1);
const destination = z.union([
  z.strictObject({ kind: z.literal('mock'), origin: z.null(), model }),
  z.strictObject({ kind: z.enum(['user', 'platform']), origin: z.string().refine(origin), model }),
]);

// Check the public shape here. Only the bound plan can establish whether the
// echoed values still match the current source, scope, costs and destination.
export const materialPlanSchema = z.strictObject({
  destination,
  source: z.strictObject({
    format: z.enum(['paste', ...materialFileFormats.options]),
    bytes: z.int().positive(),
    textBytes: z.int().nonnegative(),
    pages: z.int().nonnegative(),
    visuals: z.int().nonnegative(),
  }),
  scope: importOutlineSchema.shape.scope,
  targetId: z.string().min(1),
  strategy: z.enum(['whole', 'segmented']),
  segments: z.int().positive(),
  maxCalls: z.int().positive(),
  contextTokens: z.int().positive(),
  binding: z.string().min(1),
});
export type MaterialPlan = z.infer<typeof materialPlanSchema>;
export const materialControlSchema = z.discriminatedUnion('phase', [
  importOutlineSchema.safeExtend({ phase: z.literal('plan') }),
  importOutlineSchema.safeExtend({ phase: z.literal('run'), plan: materialPlanSchema }),
]);
export type MaterialControl = z.infer<typeof materialControlSchema>;

// JSON.stringify handles scalars and escaping. Traverse the outline explicitly:
// a valid chain can be much deeper than the JS call stack.
export function encodeMaterialControl(control: MaterialControl) {
  const pending: (string | { value: unknown })[] = [{ value: control }];
  const output: string[] = [];
  while (pending.length) {
    const item = pending.pop();
    if (typeof item === 'string') {
      output.push(item);
      continue;
    }
    const value = item?.value;
    if (!value || typeof value !== 'object') {
      output.push(JSON.stringify(value));
      continue;
    }
    const list = Array.isArray(value);
    output.push(list ? '[' : '{');
    pending.push(list ? ']' : '}');
    const keys = Object.keys(value);
    if (!list) keys.sort();
    keys.reverse().forEach((key, index) => {
      if (index) pending.push(',');
      pending.push({ value: (value as Record<string, unknown>)[key] });
      if (!list) pending.push(JSON.stringify(key) + ':');
    });
  }
  return new TextEncoder().encode(output.join(''));
}

export const multipartLimits = { control: 1_048_576, body: 22 * 1_048_576 };

export function materialTooLarge(control = false) {
  const code = 'material-too-large';
  return Object.assign(new Error(code), { status: 413, code }, control ? { limit: 'control' } : {});
}

export function projectMaterialRun(
  observed: { control: MaterialControl; controlBytes: number; bodyBytes: number },
  plan: MaterialPlan,
) {
  const controlBytes = encodeMaterialControl({
    ...observed.control,
    phase: 'run',
    plan,
  }).byteLength;
  if (controlBytes > multipartLimits.control) throw materialTooLarge(true);
  const bodyBytes = observed.bodyBytes - observed.controlBytes + controlBytes;
  if (bodyBytes > multipartLimits.body) throw materialTooLarge();
  return { bodyBytes, controlBytes };
}
