// Run the hosted step on Linux with a controlled mutation command, short probe
// deadlines and filesystem faults. Keep the sampler, signals, pipeline and finalizer.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

const yaml = parse(fs.readFileSync('.github/workflows/mutation.yml', 'utf8'));
const body = yaml.jobs.mutation.steps.find((step) => step.id === 'mutation-run').run;
const scenarios = [
  ['deadline', 'exec sleep 60', 124],
  ['initialization', 'exit 7', 7],
  ['nonzero with reports', 'exit 8', 8],
  ['missing diagnostics', 'rm reports/mutation/identity.log', 1],
  ['metadata write', ':', 1, 'exit-status.json'],
  ['partition write', ':', 1, 'partition.json'],
  ['recovery write', ':', 1, 'partition.json'],
  ['complete worker', ':', 0],
];

// Throw after the target has been written, leaving a stale success record that
// cleanup must invalidate. A second fault can prevent the recovery log itself.
const fault = `
const fs = require('node:fs');
const write = fs.writeFileSync;
let failed = false;
fs.writeFileSync = function (file, ...args) {
  if (failed && process.env.FAIL_RECOVERY && file === 'reports/mutation/finalization.log')
    throw Error('cannot rewrite failure log');
  write(file, ...args);
  if (!failed && file === 'reports/mutation/' + process.env.FAIL_PUBLISH) {
    failed = true;
    throw Error('cannot publish ' + process.env.FAIL_PUBLISH);
  }
};
`;

function checkPublication(scenario, file, read, failure, result) {
  const error = 'cannot publish ' + failure;
  assert(result.stderr.includes(error));
  assert.doesNotMatch(result.stdout, /Validated partition/);
  assert.match(result.stderr, /diagnostics only; exit 1/);
  if (scenario === 'recovery write') {
    assert.match(result.stderr, /cannot rewrite failure log/);
    assert(!fs.existsSync(file('finalization.log')));
    assert(!fs.existsSync(file('exit-status.json')));
    return;
  }
  assert.equal(read('finalization.log'), 'diagnostics-only\n' + error + '\n');
  const metadata = JSON.parse(read('exit-status.json'));
  assert.deepEqual(metadata.errors, [error]);
  assert.equal(metadata.outcome, 'diagnostics-only');
  assert.equal(metadata.exitStatus, 1);
  assert.equal(metadata.commandStatus, '0');
  assert.equal(metadata.captureStatus, '0');
}

function checkArtifacts(scenario, file, read, exit, failure, result) {
  assert(!fs.existsSync(file('accepted-completion.json')));
  if (exit) assert(!fs.existsSync(file('partition.json')));
  else assert.deepEqual(JSON.parse(read('partition.json')).statuses, { Killed: 1 });
  if (failure) return checkPublication(scenario, file, read, failure, result);
  const metadata = JSON.parse(read('exit-status.json'));
  assert.equal(metadata.outcome, exit ? 'diagnostics-only' : 'complete');
  assert.equal(metadata.exitStatus, exit);
  if (scenario === 'initialization') assert(!fs.existsSync(file('mutation.json')));
  if (scenario === 'missing diagnostics') assert.match(read('finalization.log'), /identity.log/);
  if (scenario === 'nonzero with reports')
    assert.equal(JSON.parse(read('mutation.json')).files['src/0.ts'].mutants.length, 1);
}

for (const [scenario, command, exit, failure] of scenarios) {
  test('cleanup retains diagnostics and reaps only its sampler on ' + scenario, async (t) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'mutation-cleanup-'));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const dir = path.join(cwd, 'reports/mutation');
    fs.mkdirSync(dir, { recursive: true });
    const file = (name) => path.join(dir, name);
    const read = (name) => fs.readFileSync(file(name), 'utf8');
    if (failure) fs.writeFileSync(path.join(cwd, 'fault.cjs'), fault);
    fs.copyFileSync('stryker.config.mjs', path.join(cwd, 'stryker.config.mjs'));
    fs.symlinkSync(path.resolve('scripts'), path.join(cwd, 'scripts'));
    fs.mkdirSync(path.join(cwd, 'src'));
    for (let i = 0; i < 14; i++) fs.writeFileSync(path.join(cwd, 'src', i + '.ts'), 'x');
    for (const name of ['partition.json', 'accepted-completion.json'])
      fs.writeFileSync(file(name), 'stale');
    fs.writeFileSync(
      path.join(cwd, 'pnpm'),
      `#!/bin/bash
if [ "$1" != mutation ]; then echo test; exit 0; fi
echo probe
echo 'INFO Instrumenter Instrumented 1 source file(s) with 1 mutant(s)' >stryker.log
${scenario === 'initialization' ? command : ''}
mkdir -p reports/mutation/events
cd reports/mutation
echo report >index.html
echo '{"config":{"mutate":["src/0.ts"]},"files":{"src/0.ts":{"mutants":[{"id":"0","status":"Killed"}]}},"thresholds":{"high":90,"low":70,"break":null}}' >mutation.json
echo '{"mutantPlans":[{"mutant":{"id":"0","fileName":"src/0.ts"}}]}' >events/1-onMutationTestingPlanReady.json
echo '{"result":{"status":"complete","tests":[{"id":"test"}]},"timing":{"net":1,"overhead":2}}' >events/0-onDryRunCompleted.json
cd ../..
${command}
`,
      { mode: 0o755 },
    );
    const canary = spawn('sleep', ['90']);
    try {
      const timeout = scenario === 'deadline' ? '1s' : '30s';
      const probe = body.replace('170m pnpm mutation', timeout + ' pnpm mutation');
      assert.notEqual(probe, body);
      const result = spawnSync('bash', ['-c', probe], {
        cwd,
        encoding: 'utf8',
        env: {
          ...(failure && { NODE_OPTIONS: '--require=./fault.cjs', FAIL_PUBLISH: failure }),
          ...(scenario === 'recovery write' && { FAIL_RECOVERY: 'yes' }),
          PATH: cwd + ':' + process.env.PATH,
          HOME: cwd,
          GIT_DIR: path.resolve('.git'),
          GIT_WORK_TREE: cwd,
          MUTATION_HEAD: 'a'.repeat(40),
          GITHUB_RUN_ID: '100',
          GITHUB_RUN_ATTEMPT: '1',
          MUTATION_SHARD: '0',
        },
      });
      assert.equal(result.status, exit, result.stderr + result.stdout);
      assert.doesNotMatch(result.stdout, /Accepted full/);
      assert.match(read('console.log'), /probe/);
      assert.match(read('sampler.log'), /wait_status=143\nreaped=1/);
      const pid = Number(read('sampler.log').match(/^pid=(\d+)$/m)[1]);
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      process.kill(canary.pid, 0);
      checkArtifacts(scenario, file, read, exit, failure, result);
    } finally {
      if (canary.exitCode === null && canary.kill()) await once(canary, 'exit');
    }
  });
}
