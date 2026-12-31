const PAIRS = ['A', 'B', 'C', 'D'].flatMap((row) => [row + '-zh', row + '-en']);
const SOURCES = { topic: ['baseline', 'candidate'], material: ['baseline', 'paste', 'file'] };

// Post-reveal, in-memory evidence. Endpoint and sampling are opaque non-secret aliases.
const BASELINE = 'fd6a3ee678699373f7604b0abed7789684f8f2dc';
const RUBRIC = 'fe65fa202f2ea49309cb58a30959834589e1188c';

interface Settings {
  endpoint: string;
  model: string;
  protocol: string;
  sampling: string;
  contextTokens: number;
}

interface Score extends Settings {
  anonymousId: string;
  blindUntilLock: boolean;
  locked: boolean;
  editedAfterLock: boolean;
  complete: boolean;
  sample: string;
  rubric: string;
  revision: string;
  pair: string;
  group: keyof typeof SOURCES;
  source: string;
  marks: number[];
  violation: string | null;
}

export interface QualityBatch {
  scores: Score[];
  candidate: string;
  settings: Settings;
  checks: { id: string; revision: string; passed: boolean }[];
}

function validMarks(score: Score) {
  const size = score.group === 'topic' ? 4 : 6;
  return score.marks.length === size && [...score.marks].every((mark) => [0, 1, 2].includes(mark));
}

function provenance(batch: QualityBatch, score: Score, ids: Set<string>) {
  if (!score.anonymousId.trim()) return 'empty anonymous ID';
  if (ids.has(score.anonymousId)) return 'duplicate anonymous ID';
  ids.add(score.anonymousId);
  if (!score.complete) return 'missing output';
  if (!score.blindUntilLock) return 'unblinded';
  if (!score.locked) return 'unlocked';
  if (score.editedAfterLock) return 'edited after lock';
  return matchRun(batch, score);
}

function matchRun(batch: QualityBatch, score: Score) {
  if (score.rubric !== RUBRIC || score.sample !== score.group + '/' + score.pair)
    return 'sample mismatch';
  if (score.revision !== (score.source === 'baseline' ? BASELINE : batch.candidate))
    return 'wrong revision';
  const keys = ['model', 'endpoint', 'protocol', 'sampling', 'contextTokens'] as const;
  if (keys.some((key) => score[key] !== batch.settings[key])) return 'settings mismatch';
  return undefined;
}

function checkEvidence(batch: QualityBatch, errors: string[]) {
  const required = ['A-scan-zh', 'A-scan-en', 'B-chart-zh', 'B-chart-en', 'C-mixed'];
  for (const id of new Set([...required, ...batch.checks.map((c) => c.id)])) {
    const records = batch.checks.filter((c) => c.id === id);
    const check = records[0];
    if (
      !required.includes(id) ||
      records.length !== 1 ||
      !check?.passed ||
      check.revision !== batch.candidate
    )
      errors.push('evidence ' + id);
  }
}

// Each frozen slot must occur exactly once, regardless of the revealed card order.
export function replayQuality(batch: QualityBatch) {
  const errors: string[] = [];
  const ids = new Set<string>();
  const { model, endpoint, protocol, sampling, contextTokens } = batch.settings;
  if (
    batch.candidate === BASELINE ||
    [batch.candidate, model, endpoint, protocol, sampling].some((v) => !v.trim()) ||
    !Number.isInteger(contextTokens) ||
    contextTokens <= 0
  )
    errors.push('invalid run');
  checkEvidence(batch, errors);
  const consumed = new Set<Score>();
  const pairs: Record<string, { baseline: number; candidate: number }> = {};
  function tally(group: Score['group']) {
    const counts = { wins: 0, losses: 0, ties: 0 };
    for (const pair of PAIRS) {
      const totals = SOURCES[group].map((source) => {
        const matching = batch.scores.filter(
          (s) => s.group === group && s.pair === pair && s.source === source,
        );
        matching.forEach((score) => consumed.add(score));
        const key = [group, pair, source].join('/');
        const entry = matching[0];
        if (!entry || matching.length !== 1) {
          errors.push(key + (matching.length ? ' duplicate' : ' missing'));
          return undefined;
        }
        const failure = provenance(batch, entry, ids);
        if (failure) {
          errors.push(key + ' ' + failure);
          return undefined;
        }
        if (!validMarks(entry)) {
          errors.push(key + ' invalid marks');
          return undefined;
        }
        // Dimension five is material fidelity. A zero is itself a key error.
        if (source !== 'baseline' && (entry.violation !== null || entry.marks[4] === 0))
          errors.push(key + ' key error');
        return entry.marks.reduce((sum, mark) => sum + mark, 0);
      });
      const [baseline, ...candidates] = totals;
      if (baseline === undefined || !candidates.every((v) => v !== undefined)) continue;
      const candidate = Math.min(...candidates);
      pairs[group + '/' + pair] = { baseline, candidate };
      counts[candidate > baseline ? 'wins' : candidate < baseline ? 'losses' : 'ties']++;
    }
    return counts;
  }
  const topic = tally('topic');
  const material = tally('material');
  for (const score of batch.scores) {
    if (!consumed.has(score))
      errors.push([score.group, score.pair, score.source].join('/') + ' unexpected');
  }
  return {
    topic,
    material,
    pairs,
    errors,
    pass: errors.length === 0 && topic.wins > topic.losses && material.wins > material.losses,
  };
}
