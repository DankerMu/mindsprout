import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  encodeMaterialControl,
  type MaterialControl,
  type MaterialPlan,
} from '@/contexts/ai/application/material-control';
import type { MaterialReader } from '@/contexts/ai/application/material-input';
import type { planMaterial } from '@/contexts/ai/application/material-planner';
import { decodeCanonical } from '@/shared/canonical-base64';

type Material = Awaited<ReturnType<MaterialReader>>;
type Budget = ReturnType<typeof planMaterial>;
type Run = Extract<MaterialControl, { phase: 'run' }>;
type Selection =
  | {
      kind: 'platform' | 'user';
      model: string;
      protocol: 'anthropic' | 'openai-compatible';
      endpoint: string;
      apiKey: string | undefined;
    }
  | { kind: 'mock'; model: string };

const processKey = randomBytes(32);
const lifetime = 5 * 60_000;
const expiryBytes = 8;
const tagBytes = 32;

function destinationOf(selection: Selection): MaterialPlan['destination'] {
  const { kind, model } = selection;
  if (kind === 'mock') return { kind, model, origin: null };
  const url = new URL(selection.endpoint);
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  return { kind, model, origin: url.protocol + '//' + url.hostname + ':' + port };
}

function digest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

type Segment = Extract<Budget, { strategy: 'segmented' }>['chunks'][number];
function evidence(input: Material['input'] | Segment) {
  const parts = input.parts.map((p) =>
    p.kind === 'image'
      ? [p.id, p.page, p.kind, p.width, p.height, p.mediaType, digest(p.bytes)]
      : [p.id, p.page, p.kind, p.text, 'range' in p ? p.range : null],
  );
  return [input.pages, input.kind === 'segment' ? input.segment : null, parts];
}

function signedPlans(key: Buffer, destination: MaterialPlan['destination'], contextTokens: number) {
  function disclose(
    control: MaterialControl,
    material: Material,
    budget: Budget,
    binding: string,
  ): MaterialPlan {
    const { scope, targetId } = control;
    const { strategy, segments, maxCalls } = budget;
    const { format, bytes, pages, textBytes, visuals } = material.source;
    return {
      destination: { ...destination },
      source: { format, bytes, pages, textBytes, visuals },
      scope,
      targetId,
      strategy,
      segments,
      maxCalls,
      contextTokens,
      binding,
    };
  }

  function tag(expiry: Buffer, control: MaterialControl, material: Material, budget: Budget) {
    const { roots, title, scope, targetId } = control;
    const plan = disclose(control, material, budget, '');
    const run = encodeMaterialControl({ phase: 'run', roots, title, scope, targetId, plan });
    const chunks =
      budget.strategy === 'segmented' ? [budget.contextTokens, budget.chunks.map(evidence)] : [];
    const privateInput = JSON.stringify([
      digest(material.original),
      evidence(material.input),
      chunks,
    ]);
    return createHmac('sha256', key).update(expiry).update(run).update(privateInput).digest();
  }

  return {
    issue(
      control: Extract<MaterialControl, { phase: 'plan' }>,
      material: Material,
      budget: Budget,
    ) {
      const expiry = Buffer.alloc(expiryBytes);
      expiry.writeBigUInt64BE(BigInt(Date.now() + lifetime));
      const binding = Buffer.concat([expiry, tag(expiry, control, material, budget)]).toString(
        'base64',
      );
      return disclose(control, material, budget, binding);
    },
    confirm(control: Run, material: Material, budget: Budget) {
      const { binding } = control.plan;
      const token = decodeCanonical(binding, expiryBytes + tagBytes);
      if (!token || !isDeepStrictEqual(control.plan, disclose(control, material, budget, binding)))
        return false;
      const expiry = token.subarray(0, expiryBytes);
      const expected = tag(expiry, control, material, budget);
      return (
        timingSafeEqual(token.subarray(expiryBytes), expected) &&
        BigInt(Date.now()) < expiry.readBigUInt64BE()
      );
    },
  };
}

// Derive a private request key once. No session token or credential survives in
// the disclosure or the returned methods, and restarting invalidates every plan.
export function materialConsent(
  userId: string,
  sessionToken: string,
  selection: Selection,
  contextTokens: number,
) {
  // The Anthropic SDK reads these during construction for the platform only.
  const headers =
    selection.kind === 'platform' && selection.protocol === 'anthropic'
      ? process.env.ANTHROPIC_CUSTOM_HEADERS
      : undefined;
  const key = createHmac('sha256', processKey)
    .update(JSON.stringify([userId, sessionToken, selection, headers]))
    .digest();
  return signedPlans(key, destinationOf(selection), contextTokens);
}
