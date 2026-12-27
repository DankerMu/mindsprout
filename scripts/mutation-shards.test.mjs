import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { partitions, validate } from './mutation-shards.mjs';

const script = fileURLToPath(new URL('./mutation-shards.mjs', import.meta.url));
const workflow = parse(fs.readFileSync('.github/workflows/mutation.yml', 'utf8'));
const job = workflow.jobs.mutation;
const env = { MUTATION_HEAD: 'a'.repeat(40), GITHUB_RUN_ID: '314', GITHUB_RUN_ATTEMPT: '1' };
const thresholds = { high: 90, low: 70, break: null };
const testId = 'src/a.test.ts#example';
const sources = [
  'src/app/[id]/route.ts',
  ...Array.from({ length: 13 }, (_, i) => 'src/' + i + '.tsx'),
];

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'mutation-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const write = (file, data) => {
    const dest = path.join(cwd, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, typeof data === 'string' ? data : JSON.stringify(data));
  };
  sources.forEach((file, i) => write(file, 'x'.repeat(15 - i)));
  for (const file of [
    'src/skipped.test.ts',
    'src/app/page.tsx',
    'src/app/[id]/layout.tsx',
    'src/image.png',
  ])
    write(file, 'x');
  const run = (command, shard = 'full') =>
    spawnSync(process.execPath, [script, command], {
      cwd,
      encoding: 'utf8',
      env: { ...env, MUTATION_SHARD: shard, GITHUB_STEP_SUMMARY: 'summary' },
    });
  const read = (file) => JSON.parse(fs.readFileSync(path.join(cwd, file), 'utf8'));
  return { cwd, write, read, run };
}

test('partition command preserves configured positives and exclusions and escapes bracket paths', (t) => {
  const { cwd, run, write } = fixture(t);
  const buckets = partitions(cwd);
  assert.deepEqual(
    buckets,
    sources.map((f) => [f]),
  );
  assert.equal(run('select', '0').stdout.trim(), 'src/app/[[]id[]]/route.ts');
  assert.equal(run('select', '14').status, 1);
  fs.rmSync(path.join(cwd, sources[2]));
  assert.throws(() => partitions(cwd), /Empty/);
  write(sources[2], 'x'.repeat(13));
  write('src/a.ts', 'a');
  write('src/b.ts', 'b');
  assert.deepEqual(partitions(cwd)[13], [sources[13], 'src/a.ts']);
  assert.deepEqual(partitions(cwd)[12], [sources[12], 'src/b.ts']);
  write('src/bad,pattern.ts', '');
  assert.throws(() => partitions(cwd), /pattern/);
});

function evidence(f, shard) {
  const full = shard === 'full';
  const source = sources[Number(shard)];
  const mut = { id: '0', fileName: source };
  const log =
    '12:00:00 (100) INFO Instrumenter Instrumented ' +
    (full ? '14' : '1') +
    ' source file(s) with ' +
    (full ? '14' : '1') +
    ' mutant(s)';
  const dry = {
    result: { status: 'complete', tests: [{ id: testId }, { id: testId }] },
    timing: { net: 11, overhead: 12 },
  };
  const plan = { mutantPlans: [{ mutant: mut }] };
  const report = {
    config: { mutate: [shard === 0 || shard === '0' ? 'src/app/[[]id[]]/route.ts' : source] },
    thresholds,
    files: { [source]: { mutants: [{ id: '0', status: 'RuntimeError' }] } },
  };
  const save = () => {
    f.write('reports/mutation/stryker.log', log);
    f.write('reports/mutation/events/00000-onDryRunCompleted.json', dry);
    if (!full) {
      f.write('reports/mutation/index.html', 'report');
      f.write('reports/mutation/mutation.json', report);
      f.write('reports/mutation/events/00001-onMutationTestingPlanReady.json', plan);
    }
  };
  save();
  return { dry, report, plan, save };
}

test('worker rejects mismatched reports and missing or ambiguous native evidence', (t) => {
  const f = fixture(t);
  const check = () => validate(f.cwd, { ...env, MUTATION_SHARD: '0' });
  const { plan, report, dry, save } = evidence(f, '0');
  const source = sources[0];
  const result = report.files[source].mutants[0];
  f.write(
    'reports/mutation/stryker.log',
    'INFO Instrumenter Instrumented 2 source file(s) with 1 mutant(s)',
  );
  assert.throws(check, /file count/);
  f.write(
    'reports/mutation/stryker.log',
    'INFO Instrumenter Instrumented 1 source file(s) with 2 mutant(s)',
  );
  assert.throws(check, /Incomplete/);
  const mutate = report.config.mutate;
  report.config.mutate = ['src/**/*.ts'];
  save();
  assert.throws(check, /Wrong mutation input/);
  report.config.mutate = mutate;
  save();
  assert.deepEqual(check().statuses, { RuntimeError: 1 });
  for (const status of ['Killed', 'Survived', 'Timeout', 'NoCoverage', 'CompileError', 'Ignored']) {
    result.status = status;
    save();
    assert.deepEqual(check().statuses, { [status]: 1 });
  }
  for (const status of ['Pending', 'Unexpected']) {
    result.status = status;
    save();
    assert.throws(check, /status/);
  }
  result.status = 'Killed';
  plan.mutantPlans.push(plan.mutantPlans[0]);
  save();
  assert.throws(check, /Duplicate planned/);
  plan.mutantPlans.pop();
  report.files[source].mutants.push(result);
  save();
  assert.throws(check, /Duplicate result/);
  report.files[source].mutants = [];
  save();
  assert.throws(check, /Missing planned/);
  report.files[source].mutants = [{ ...result, id: '2' }];
  save();
  assert.throws(check, /Unexpected result/);
  report.files = { [sources[1]]: { mutants: [result] } };
  save();
  assert.throws(check, /source/i);
  plan.mutantPlans[0].mutant.fileName = sources[1];
  save();
  assert.throws(check, /source/i);
  plan.mutantPlans[0].mutant.fileName = source;
  report.files = { [source]: { mutants: [result] } };
  report.thresholds = { ...thresholds, break: 1 };
  save();
  assert.throws(check, /threshold/i);
  report.thresholds = thresholds;
  dry.result.tests = [];
  save();
  assert.throws(check, /test/i);
  dry.result.tests = [{ id: testId }];
  save();
  for (const name of [
    'index.html',
    'mutation.json',
    'stryker.log',
    'events/00000-onDryRunCompleted.json',
    'events/00001-onMutationTestingPlanReady.json',
  ]) {
    f.write('reports/mutation/' + name, '');
    assert.throws(check);
    save();
  }
  f.write('reports/mutation/events/00002-onMutationTestingPlanReady.json', plan);
  assert.throws(check, /plan/i);
});

test('worker rejects swapped result IDs between two sources of the same partition', (t) => {
  const f = fixture(t);
  const check = () => validate(f.cwd, { ...env, MUTATION_SHARD: '13' });
  const other = 'src/a.ts';
  f.write(other, 'a'); // The smallest input joins the lightest of the 14 buckets.
  const { plan, report, save } = evidence(f, '13');
  report.config.mutate.push(other);
  plan.mutantPlans.push({ mutant: { id: '1', fileName: other } });
  report.files[other] = { mutants: [{ id: '1', status: 'Killed' }] };
  save();
  f.write(
    'reports/mutation/stryker.log',
    'INFO Instrumenter Instrumented 2 source file(s) with 2 mutant(s)',
  );
  assert.deepEqual(check().statuses, { RuntimeError: 1, Killed: 1 });
  report.files[sources[13]].mutants[0].id = '1';
  report.files[other].mutants[0].id = '0';
  f.write('reports/mutation/mutation.json', report);
  assert.throws(check, /Wrong source/);
});

function indexes(f) {
  const all = {};
  for (const shard of ['full', ...sources.keys()]) {
    evidence(f, shard);
    all[shard] = {
      ...validate(f.cwd, { ...env, MUTATION_SHARD: String(shard) }),
      outcome: 'complete',
      exitStatus: 0,
      commandStatus: '0',
      captureStatus: '0',
      errors: [],
    };
  }
  return all;
}

test('acceptance requires a complete same-run partition set and matching full selection', (t) => {
  const f = fixture(t);
  const all = indexes(f);
  const file = (k) => 'indexes/mutation-index-1-' + k + '/partition.json';
  const marker = 'reports/mutation/accepted-completion.json';
  for (const [id, proof] of Object.entries(all)) f.write(file(id), proof);
  const accepted = f.run('aggregate');
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.stdout, /Accepted full mutation completion: 14 planned results/);
  assert.deepEqual(f.read(marker).statuses, { RuntimeError: 14 });
  assert.ok(fs.statSync(path.join(f.cwd, 'summary')).size < 1024);
  for (const change of [
    { sha: 'wrong' },
    { attempt: '2' },
    { run: '1' },
    { shard: '1' },
    { files: [sources[1]] },
    { outcome: 'diagnostics-only' },
    { exitStatus: 1 },
    { commandStatus: '124' },
    { captureStatus: '1' },
    { errors: ['incomplete diagnostics'] },
    { timing: { net: 1, overhead: -1 } },
    { planned: 2 },
    { results: 2 },
    { thresholds: { ...thresholds, low: 10 } },
    { statuses: { Pending: 1 } },
    { statuses: { Killed: -1, Ignored: 2 } },
    { tests: ['different'] },
  ]) {
    f.write(file(0), { ...all[0], ...change });
    const r = f.run('aggregate');
    assert.equal(r.status, 1, JSON.stringify(change));
    assert.ok(!fs.existsSync(path.join(f.cwd, marker)));
    assert.doesNotMatch(r.stdout, /Accepted full/);
  }
  f.write(file(0), all[0]);
  for (const change of [{ tests: [testId] }, { instrumented: 15 }]) {
    f.write(file('full'), { ...all.full, ...change });
    assert.equal(f.run('aggregate').status, 1);
  }
  f.write(file('full'), all.full);
  f.write(file('extra'), all[0]);
  assert.equal(f.run('aggregate').status, 1);
  fs.rmSync(path.dirname(path.join(f.cwd, file('extra'))), { recursive: true });
  fs.unlinkSync(path.join(f.cwd, file(3)));
  assert.equal(f.run('aggregate').status, 1);
});

test('a failure publishing global results leaves no success claim', (t) => {
  const f = fixture(t);
  for (const [key, proof] of Object.entries(indexes(f)))
    f.write('indexes/mutation-index-1-' + key + '/partition.json', proof);
  const dest = path.join(f.cwd, 'reports/mutation/accepted-completion.json');
  fs.mkdirSync(dest + '.partial');
  const result = f.run('aggregate');
  assert.equal(result.status, 1);
  assert(!fs.existsSync(dest));
  assert(!fs.existsSync(path.join(f.cwd, 'summary')));
  fs.rmdirSync(dest + '.partial');
  fs.mkdirSync(path.join(f.cwd, 'summary'));
  assert.equal(f.run('aggregate').status, 1);
  assert(!fs.existsSync(dest));
});

test('the workflow preserves deadlines, required triggers and runs every partition independently', () => {
  assert.deepEqual(job.strategy.matrix.shard, ['full', ...sources.keys()]);
  assert.equal(job.strategy['fail-fast'], false);
  assert.equal(job['timeout-minutes'], 180);
  const body = job.steps.find((s) => s.id === 'mutation-run').run;
  assert.match(body, /170m pnpm mutation/);
  assert.match(body, /GITHUB_STEP_SUMMARY=\/dev\/null/);
  assert.doesNotMatch(body, /Accepted full mutation completion/);
  assert.equal(workflow.jobs.aggregate.needs, 'mutation');
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  for (const file of [
    'package.json',
    'pnpm-lock.yaml',
    'stryker.config.mjs',
    'vitest.config.ts',
    '.tool-versions',
    '.github/workflows/mutation.yml',
    'scripts/mutation-*.mjs',
  ])
    assert.ok(workflow.on.pull_request.paths.includes(file), file);
});
