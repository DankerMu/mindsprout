// The matrix runs complete files. Native IDs restart in each worker, so only
// disjoint sources and a single workflow attempt can be combined (decision 0071).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import config from '../stryker.config.mjs';

const count = 14;
const terminal = new Set([
  'Killed',
  'Survived',
  'Timeout',
  'NoCoverage',
  'RuntimeError',
  'CompileError',
  'Ignored',
]);

export function partitions(root) {
  const files = [];
  for (const item of fs.readdirSync(path.join(root, 'src'), {
    withFileTypes: true,
    recursive: true,
  })) {
    const file = path.relative(root, path.join(item.parentPath, item.name));
    assert(!item.isSymbolicLink(), 'Symlink in mutation tree: ' + file);
    if (!item.isFile()) continue;
    const included = config.mutate.reduce(
      (keep, rule) =>
        rule.startsWith('!')
          ? keep && !path.matchesGlob(file, rule.slice(1))
          : keep || path.matchesGlob(file, rule),
      false,
    );
    if (!included) continue;
    assert(/^[\w./[\]-]+$/.test(file), 'Unsafe mutation pattern: ' + file);
    files.push({ file, size: fs.statSync(path.join(root, file)).size });
  }
  files.sort((a, b) => b.size - a.size || (a.file < b.file ? -1 : 1));
  const bins = Array.from({ length: count }, () => ({ files: [], size: 0 }));
  for (const { file, size } of files) {
    const bin = bins.reduce((a, b) => (a.size <= b.size ? a : b));
    bin.files.push(file);
    bin.size += size;
  }
  assert(
    bins.every((bin) => bin.files.length),
    'Empty mutation partition',
  );
  return bins.map((bin) => bin.files);
}

function patterns(files) {
  return files.map((file) => file.replace(/[[\]]/g, (c) => '[' + c + ']'));
}

function read(file) {
  const stat = fs.lstatSync(file);
  assert(stat.isFile() && stat.size > 0, 'Missing or empty artifact: ' + file);
  return fs.readFileSync(file, 'utf8');
}

function nativeEvidence(dir) {
  const matches = [
    ...read(path.join(dir, 'stryker.log')).matchAll(
      /INFO Instrumenter Instrumented (\d+) source file\(s\) with (\d+) mutant\(s\)/g,
    ),
  ];
  assert.equal(matches.length, 1, 'Expected one instrumentation count');
  const event = (name) => {
    const events = path.join(dir, 'events');
    const found = fs.readdirSync(events).filter((f) => f.endsWith('-' + name + '.json'));
    assert.equal(found.length, 1, 'Expected one ' + name + ' event');
    return JSON.parse(read(path.join(events, found[0])));
  };
  const { result, timing } = event('onDryRunCompleted');
  assert.equal(result.status, 'complete');
  const tests = result.tests.map((test) => test.id);
  assert(
    tests.length && tests.every((id) => typeof id === 'string' && id),
    'Invalid dry-run tests',
  );
  return {
    event,
    sources: Number(matches[0][1]),
    instrumented: Number(matches[0][2]),
    tests,
    timing,
  };
}

function nativeResults(root, dir, files, plan) {
  read(path.join(dir, 'index.html'));
  const report = JSON.parse(read(path.join(dir, 'mutation.json')));
  assert.deepEqual(report.thresholds, config.thresholds, 'Report threshold mismatch');
  assert.deepEqual(report.config.mutate, patterns(files), 'Wrong mutation input');
  assert(Array.isArray(plan) && plan.length, 'Mutation plan must be nonempty');
  const source = (file) => {
    assert(typeof file === 'string' && file, 'Invalid source path');
    const name = path.relative(root, path.resolve(root, file.replaceAll('\\', '/')));
    assert(files.includes(name), 'Unexpected source: ' + name);
    return name;
  };
  const planned = new Map();
  for (const { mutant } of plan) {
    assert(typeof mutant.id === 'string' && mutant.id, 'Invalid planned ID');
    assert(!planned.has(mutant.id), 'Duplicate planned ID');
    planned.set(mutant.id, source(mutant.fileName));
  }
  const results = new Set();
  const statuses = {};
  for (const [file, entry] of Object.entries(report.files)) {
    const name = source(file);
    assert(Array.isArray(entry.mutants), 'Invalid report mutants');
    for (const { id, status } of entry.mutants) {
      assert(!results.has(id), 'Duplicate result ID');
      assert(planned.has(id), 'Unexpected result ID');
      assert.equal(planned.get(id), name, 'Wrong source');
      assert(terminal.has(status), 'Invalid terminal status');
      results.add(id);
      statuses[status] = (statuses[status] ?? 0) + 1;
    }
  }
  assert.equal(results.size, planned.size, 'Missing planned results');
  return { planned: planned.size, results: results.size, statuses, thresholds: report.thresholds };
}

function identity(env) {
  const { MUTATION_HEAD: sha, GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt } = env;
  assert(
    /^[a-f0-9]{40}$/.test(sha) && /^\d+$/.test(run) && /^\d+$/.test(attempt),
    'Missing workflow identity',
  );
  return { sha, run, attempt };
}

// Called only after successful command, capture and cleanup.
export function validate(root, env) {
  const shard = env.MUTATION_SHARD;
  const bins = partitions(root);
  const files = shard === 'full' ? bins.flat() : bins[shard];
  const dir = path.join(root, 'reports/mutation');
  const { event, sources, ...evidence } = nativeEvidence(dir);
  assert.equal(sources, files.length, 'Instrumented file count mismatch');
  const proof = { ...identity(env), shard, files, ...evidence };
  if (shard === 'full') return proof;
  const result = nativeResults(root, dir, files, event('onMutationTestingPlanReady').mutantPlans);
  assert.equal(result.planned, proof.instrumented, 'Incomplete native plan');
  return { ...proof, ...result };
}

function checkIndex(directory, expected) {
  const { attempt, shard } = expected;
  const dir = path.join(directory, 'mutation-index-' + attempt + '-' + shard);
  assert(fs.lstatSync(dir).isDirectory(), 'Invalid index directory');
  const data = JSON.parse(read(path.join(dir, 'partition.json')));
  for (const [key, value] of Object.entries(expected))
    assert.deepEqual(data[key], value, 'Partition mismatch: ' + key);
  assert(
    Number.isSafeInteger(data.instrumented) && data.instrumented > 0,
    'Invalid instrumented count',
  );
  for (const key of ['net', 'overhead'])
    assert(Number.isFinite(data.timing[key]) && data.timing[key] >= 0, 'Invalid timing');
  assert(
    data.tests.length && data.tests.every((id) => typeof id === 'string' && id),
    'Invalid tests',
  );
  return data;
}

// Parameterized tests can share a native ID. Count occurrences within a run
// and take the maximum across overlapping suites, preserving their multiplicity.
function includeTests(union, tests) {
  const counts = new Map();
  for (const id of tests) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const [id, n] of counts) union.set(id, Math.max(union.get(id) ?? 0, n));
  return union;
}

function combine(directory, env) {
  const expected = {
    ...identity(env),
    outcome: 'complete',
    exitStatus: 0,
    commandStatus: '0',
    captureStatus: '0',
    errors: [],
  };
  const bins = partitions('.');
  assert.equal(fs.readdirSync(directory).length, count + 1, 'Unexpected partition count');
  const full = checkIndex(directory, { ...expected, shard: 'full', files: bins.flat() });
  const statuses = {};
  const union = new Map();
  const workers = bins.map((files, index) => {
    const data = checkIndex(directory, {
      ...expected,
      shard: String(index),
      files,
      thresholds: config.thresholds,
    });
    assert.equal(data.planned, data.instrumented);
    assert.equal(data.results, data.planned);
    let total = 0;
    for (const [status, n] of Object.entries(data.statuses)) {
      assert(terminal.has(status) && Number.isSafeInteger(n) && n > 0, 'Invalid result counts');
      statuses[status] = (statuses[status] ?? 0) + n;
      total += n;
    }
    assert.equal(total, data.results, 'Wrong status total');
    includeTests(union, data.tests);
    return { shard: index, files, results: total, tests: data.tests.length, timing: data.timing };
  });
  assert.deepEqual(union, includeTests(new Map(), full.tests), 'Different initial tests');
  const results = workers.reduce((sum, w) => sum + w.results, 0);
  assert.equal(results, full.instrumented, 'Full instrumentation mismatch');
  return {
    ...expected,
    planned: full.instrumented,
    results,
    statuses,
    thresholds: config.thresholds,
    tests: full.tests.length,
    timing: full.timing,
    workers,
  };
}

function aggregate() {
  const dest = 'reports/mutation/accepted-completion.json';
  fs.rmSync(dest, { force: true });
  const result = combine('indexes', process.env);
  const message = 'Accepted full mutation completion: ' + result.results + ' planned results';
  const summary = [
    message,
    '',
    ...Object.entries(result.statuses).map(([status, n]) => '- ' + status + ': ' + n),
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest + '.partial', JSON.stringify(result, null, 2), { flag: 'wx' });
  fs.renameSync(dest + '.partial', dest);
  try {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  } catch (error) {
    fs.rmSync(dest);
    throw error;
  }
  console.log(message);
}

if (import.meta.main) {
  if (process.argv[2] === 'aggregate') aggregate();
  else {
    assert.equal(process.argv[2], 'select');
    const files = partitions('.')[process.env.MUTATION_SHARD];
    assert(Array.isArray(files) && files.length, 'Invalid mutation shard');
    console.log(patterns(files).join(','));
  }
}
