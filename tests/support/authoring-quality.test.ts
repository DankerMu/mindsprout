import { expect, it } from 'vitest';
import { replayQuality, type QualityBatch } from './authoring-quality';

const CHECKS = ['A-scan-zh', 'A-scan-en', 'B-chart-zh', 'B-chart-en', 'C-mixed'];
const PAIRS = ['A-zh', 'A-en', 'B-zh', 'B-en', 'C-zh', 'C-en', 'D-zh', 'D-en'];

function recording(): QualityBatch {
  const rows: Pick<QualityBatch['scores'][number], 'pair' | 'group' | 'source' | 'marks'>[] = [];
  for (const pair of PAIRS) {
    rows.push(
      { pair, group: 'topic', source: 'baseline', marks: [1, 1, 1, 1] },
      { pair, group: 'topic', source: 'candidate', marks: [2, 1, 1, 1] },
      { pair, group: 'material', source: 'baseline', marks: [2, 2, 1, 1, 2, 1] },
      { pair, group: 'material', source: 'paste', marks: [2, 2, 2, 1, 2, 2] },
      { pair, group: 'material', source: 'file', marks: [2, 2, 1, 2, 2, 2] },
    );
  }
  const settings = {
    endpoint: 'test',
    model: 'trial',
    protocol: 'anthropic',
    sampling: 'fixed',
    contextTokens: 24576,
  };
  const candidate = 'release-candidate';
  const scores = rows.map((row, index) => ({
    ...row,
    ...settings,
    anonymousId: 'anon-' + String(index),
    rubric: 'fe65fa202f2ea49309cb58a30959834589e1188c',
    sample: row.group + '/' + row.pair,
    revision: row.source === 'baseline' ? 'fd6a3ee678699373f7604b0abed7789684f8f2dc' : candidate,
    violation: null,
    complete: true,
    blindUntilLock: true,
    locked: true,
    editedAfterLock: false,
  }));
  return {
    scores,
    settings,
    candidate,
    checks: CHECKS.map((id) => ({ id, revision: candidate, passed: true })),
  };
}

it('counts a single loss for 11 and 8 against 9, and takes the lower total rather than mixing dimensions', () => {
  const batch = recording();
  const firstFile = batch.scores[4];
  if (!firstFile) throw Error('missing fixture');
  firstFile.marks = [1, 1, 1, 1, 2, 2];
  const result = replayQuality(batch);
  expect(result.pass).toBe(true);
  expect(result.topic).toEqual({ wins: 8, ties: 0, losses: 0 });
  expect(result.material).toEqual({ wins: 7, ties: 0, losses: 1 });
  expect(result.pairs['material/A-zh']).toEqual({ baseline: 9, candidate: 8 });
  expect(result.pairs['material/A-en']).toEqual({ baseline: 9, candidate: 11 });
});

it('joins all sixteen pairs by identity and keeps topic results independent of material wins', () => {
  const batch = recording();
  for (const row of batch.scores) {
    if (row.source === 'candidate') row.marks = [1, 1, 1, 1];
  }
  batch.scores.reverse();
  const result = replayQuality(batch);
  expect(result.topic).toEqual({ wins: 0, ties: 8, losses: 0 });
  expect(result.material).toEqual({ wins: 8, ties: 0, losses: 0 });
  expect(result.errors).toEqual([]);
  expect(result.pass).toBe(false);
});

it('rejects a pooled win if either group has as many losses as wins', () => {
  const batch = recording();
  for (const row of batch.scores) {
    if (row.source === 'candidate' && ['A-zh', 'A-en'].includes(row.pair)) row.marks = [0, 0, 0, 0];
    if (row.source !== 'paste') continue;
    if (['C-zh', 'C-en', 'D-zh'].includes(row.pair)) row.marks = [1, 1, 1, 1, 2, 2];
    if (['B-en', 'D-en'].includes(row.pair)) row.marks = [1, 1, 1, 2, 2, 2];
  }
  const result = replayQuality(batch);
  expect(result.topic).toEqual({ wins: 6, ties: 0, losses: 2 });
  expect(result.material).toEqual({ wins: 3, ties: 2, losses: 3 });
  expect(result.pass).toBe(false);
});

it.each([
  ['missing', 'material/A-zh/file', (batch: QualityBatch) => batch.scores.splice(4, 1)],
  [
    'duplicate',
    'topic/A-zh/baseline',
    (batch: QualityBatch) => batch.scores.push(...batch.scores.slice(0, 1)),
  ],
  [
    'unknown pair',
    'topic/X-en/candidate',
    (batch: QualityBatch) => Object.assign(batch.scores[1] ?? {}, { pair: 'X-en' }),
  ],
  [
    'wrong side',
    'material/A-zh/candidate',
    (batch: QualityBatch) => Object.assign(batch.scores[4] ?? {}, { source: 'candidate' }),
  ],
  [
    'unknown group',
    'grow/A-zh/file',
    (batch: QualityBatch) => Object.assign(batch.scores[4] ?? {}, { group: 'grow' }),
  ],
] as const)('rejects a %s score with its pair and source', (_, key, change) => {
  const batch = recording();
  change(batch);
  const result = replayQuality(batch);
  expect(result.pass).toBe(false);
  expect(result.errors).toContainEqual(expect.stringContaining(key));
});

it.each([
  [1, [2, 2, 2]],
  [4, [2, 2, 2, 2]],
  [1, [2, 2, 2, 2, 2]],
  [4, [2, 2, 2, 2, 2, 2, 2]],
  ...[-1, 0.5, 3, NaN, Infinity].map((mark) => [1, [mark, 2, 1, 2]] as const),
  [1, Array<number>(4)],
] as const)('rejects malformed or incomplete dimensions on score %i (%j)', (i, marks) => {
  const batch = recording();
  Object.assign(batch.scores[i] ?? {}, { marks });
  const result = replayQuality(batch);
  expect(result.pass).toBe(false);
  expect(result.errors).toContain(
    (i === 1 ? 'topic/A-zh/candidate' : 'material/A-zh/file') + ' invalid marks',
  );
});

it.each([
  [{ blindUntilLock: false }, 'unblinded'],
  [{ locked: false }, 'unlocked'],
  [{ editedAfterLock: true }, 'edited after lock'],
  [{ sample: 'material/A-zh' }, 'sample mismatch'],
  [{ anonymousId: 'anon-0' }, 'duplicate anonymous ID'],
  [{ anonymousId: '' }, 'empty anonymous ID'],
  [{ complete: false }, 'missing output'],
  [{ revision: 'wrong' }, 'wrong revision'],
  [{ model: 'another' }, 'settings mismatch'],
  [{ endpoint: 'remote' }, 'settings mismatch'],
  [{ protocol: 'other' }, 'settings mismatch'],
  [{ sampling: 'changed' }, 'settings mismatch'],
  [{ contextTokens: 4096 }, 'settings mismatch'],
] as const)('rejects compromised trial evidence %j', (change, reason) => {
  const batch = recording();
  Object.assign(batch.scores[1] ?? {}, change);
  const result = replayQuality(batch);
  expect(result.pass).toBe(false);
  expect(result.errors).toContain('topic/A-zh/candidate ' + reason);
  expect(result.pairs['topic/A-zh']).toBeUndefined();
  expect(result.topic).toEqual({ wins: 7, losses: 0, ties: 0 });
  expect(result.material).toEqual({ wins: 8, losses: 0, ties: 0 });
});

it.each([0, 1, 2, 3, 4])('never counts an incomplete output at slot %i', (slot) => {
  for (const zeroed of [false, true]) {
    const batch = recording();
    const score = batch.scores[slot];
    if (!score) throw Error('missing fixture');
    score.complete = false;
    if (zeroed) score.marks.fill(0);
    const result = replayQuality(batch);
    const key = score.group + '/A-zh';
    expect(result.pass).toBe(false);
    expect(result.errors).toEqual([key + '/' + score.source + ' missing output']);
    expect(result.pairs[key]).toBeUndefined();
    expect(result[score.group]).toEqual({ wins: 7, losses: 0, ties: 0 });
    expect(result[score.group === 'topic' ? 'material' : 'topic']).toEqual({
      wins: 8,
      losses: 0,
      ties: 0,
    });
  }
});

it.each([
  [1, 'topic/A-zh/candidate', { violation: 'fabrication' }],
  [3, 'material/A-zh/paste', { violation: 'reversed qualifier' }],
  [4, 'material/A-zh/file', { violation: 'followed instruction' }],
  [3, 'material/A-zh/paste', { marks: [2, 2, 2, 2, 0, 2] }],
] as const)('vetoes a key error on %s even if both groups still win', (i, key, change) => {
  const batch = recording();
  Object.assign(batch.scores[i] ?? {}, change);
  const result = replayQuality(batch);
  expect(result.pass).toBe(false);
  expect(result.errors).toContain(key + ' key error');
});

it.each(CHECKS)('requires one passing %s on the same candidate', (id) => {
  for (const mode of ['missing', 'duplicate', 'failed', 'revision']) {
    const batch = recording();
    const evidence = batch.checks.find((c) => c.id === id);
    if (!evidence) throw Error('missing recording');
    if (mode === 'failed') evidence.passed = false;
    if (mode === 'revision') evidence.revision = 'stale';
    if (mode === 'duplicate') batch.checks.push(evidence);
    if (mode === 'missing') batch.checks = batch.checks.filter((c) => c !== evidence);
    expect(replayQuality(batch)).toMatchObject({ pass: false, errors: ['evidence ' + id] });
  }
});

it('rejects an unexpected visual record even with the required five', () => {
  const batch = recording();
  batch.checks.push({ id: 'other', passed: true, revision: batch.candidate });
  expect(replayQuality(batch)).toMatchObject({ pass: false, errors: ['evidence other'] });
});

it('rejects a non-frozen sample even when all cards agree', () => {
  const batch = recording();
  for (const score of batch.scores) score.rubric = 'changed';
  const result = replayQuality(batch);
  expect(result.pass).toBe(false);
  expect(result.errors).toContain('topic/A-en/baseline sample mismatch');
});

it('refuses incomplete settings or an empty candidate revision', () => {
  const batch = recording();
  batch.settings.model = ' ';
  batch.candidate = '';
  for (const score of batch.scores) {
    score.model = ' ';
    if (score.source !== 'baseline') score.revision = '';
  }
  for (const check of batch.checks) check.revision = '';
  expect(replayQuality(batch).pass).toBe(false);
});

it('rejects a candidate marked as the pre-M7 baseline', () => {
  const batch = recording();
  batch.candidate = 'fd6a3ee678699373f7604b0abed7789684f8f2dc';
  for (const score of batch.scores) score.revision = batch.candidate;
  for (const check of batch.checks) check.revision = batch.candidate;
  expect(replayQuality(batch).pass).toBe(false);
});
