import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(new URL('./changesets-release.mjs', import.meta.url));
const currentVersion = '0.3.0';
const currentTag = `v${currentVersion}`;
const repository = 'acme/mindsprout';
const dummyToken = 'fixture-release-token-must-not-leak';
const apiErrorBody = 'fixture-api-error-body-must-not-leak';
const runId = '519';
const runAttempt = '7';
const requestFilename = `changesets-release-${runId}-${runAttempt}.json`;

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed:\n${result.stderr}`);
  return result.stdout.trim();
}

function writeVersion(directory, version) {
  writeFileSync(
    join(directory, 'package.json'),
    `${JSON.stringify({ name: 'release-fixture', version, private: true }, null, 2)}\n`,
  );
}

function createRepository(root, previousVersion, version) {
  const directory = join(root, 'repository');
  mkdirSync(directory);
  git(directory, ['init', '--quiet']);
  git(directory, ['config', 'user.email', 'release-fixture@example.invalid']);
  git(directory, ['config', 'user.name', 'Release Fixture']);
  writeVersion(directory, previousVersion);
  git(directory, ['add', 'package.json']);
  git(directory, ['commit', '--quiet', '-m', `Version ${previousVersion}`]);
  writeVersion(directory, version);
  git(directory, ['add', 'package.json']);
  git(directory, ['commit', '--quiet', '--allow-empty', '-m', `Version ${version}`]);
  return directory;
}

function installFakePnpm(root) {
  const bin = join(root, 'bin');
  const log = join(root, 'pnpm-calls.jsonl');
  mkdirSync(bin);
  const executable = join(bin, 'pnpm');
  writeFileSync(
    executable,
    `#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_PNPM_LOG, JSON.stringify(args) + '\\n');
if (args.join(' ') !== 'exec changeset git-tag') {
  console.error('Unexpected pnpm invocation: ' + args.join(' '));
  process.exit(64);
}
console.log('Changesets CLI 3.0.3 fixture');
console.log('Created git tags:');
console.log('- ' + process.env.EXPECTED_TAG);
if (process.env.FAKE_CHANGESET_BEHAVIOR === 'failure') process.exit(23);
if (process.env.FAKE_CHANGESET_BEHAVIOR !== 'missing-tag') {
  const tagged = spawnSync('git', ['tag', process.env.EXPECTED_TAG], { stdio: 'inherit' });
  process.exit(tagged.status ?? 1);
}
`,
  );
  chmodSync(executable, 0o755);
  return { bin, log };
}

async function createFixture(t, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'changesets-release-'));
  const state = { tag: false, release: false, tagStatus: null, releaseStatus: null };
  const requests = [];
  const tagPath = `/repos/${repository}/git/ref/tags/${currentTag}`;
  const releasePath = `/repos/${repository}/releases/tags/${currentTag}`;
  const server = createServer((request, response) => {
    requests.push({ method: request.method, url: request.url });
    if (request.method !== 'GET') {
      response.writeHead(405, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ message: apiErrorBody }));
      return;
    }
    const kind = request.url === tagPath ? 'tag' : request.url === releasePath ? 'release' : null;
    if (!kind) {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ message: apiErrorBody }));
      return;
    }
    const status = state[`${kind}Status`] ?? (state[kind] ? 200 : 404);
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ message: status === 200 ? 'present' : apiErrorBody }));
  });
  t.after(async () => {
    try {
      if (server.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
          server.closeAllConnections();
        });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const previousVersion = options.previousVersion ?? '0.2.0';
  const version = options.version ?? currentVersion;
  const cwd = createRepository(root, previousVersion, version);
  const runnerTemp = join(root, 'runner-temp');
  mkdirSync(runnerTemp);
  const fakePnpm = installFakePnpm(root);
  const env = {
    ...process.env,
    PATH: `${fakePnpm.bin}${delimiter}${process.env.PATH}`,
    FAKE_PNPM_LOG: fakePnpm.log,
    FAKE_CHANGESET_BEHAVIOR: 'success',
    EXPECTED_TAG: currentTag,
    RUNNER_TEMP: runnerTemp,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: runAttempt,
    GITHUB_REPOSITORY: repository,
    GITHUB_TOKEN: dummyToken,
    GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
  };
  return { cwd, env, fakePnpm, requests, runnerTemp, state };
}

function runEntrypoint(fixture, mode) {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [scriptPath, mode],
      { cwd: fixture.cwd, env: fixture.env, encoding: 'utf8', timeout: 10_000 },
      (error, stdout, stderr) => {
        if (error && (typeof error.code !== 'number' || error.signal || error.killed)) {
          reject(error);
          return;
        }
        const result = { status: error?.code ?? 0, stdout, stderr };
        const output = `${stdout}\n${stderr}`;
        assert.ok(!output.includes(dummyToken), 'Release output leaked the credential');
        assert.ok(!output.includes(apiErrorBody), 'Release output leaked an API error body');
        assert.ok(
          fixture.requests.every((request) => request.method === 'GET'),
          `Release fixture received a mutating request: ${JSON.stringify(fixture.requests)}`,
        );
        resolve(result);
      },
    );
  });
}

function diagnostic(result) {
  return `exit ${result.status}:\n${result.stdout}\n${result.stderr}`;
}

function cliCalls(fixture) {
  if (!existsSync(fixture.fakePnpm.log)) return [];
  return readFileSync(fixture.fakePnpm.log, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function requestFiles(fixture) {
  return readdirSync(fixture.runnerTemp).sort();
}

function assertNoPublication(fixture) {
  assert.deepEqual(cliCalls(fixture), []);
  assert.deepEqual(requestFiles(fixture), []);
}

function assertNoMarker(result) {
  assert.ok(!result.stdout.includes('New tag:'), diagnostic(result));
}

async function publishForVerification(t) {
  const fixture = await createFixture(t);
  const published = await runEntrypoint(fixture, 'publish');
  assert.equal(published.status, 0, diagnostic(published));
  assert.deepEqual(requestFiles(fixture), [requestFilename]);
  return fixture;
}

test('a version bump hands CLI 3.0.3 output to the action and verifies both artifacts', async (t) => {
  const fixture = await createFixture(t);
  const published = await runEntrypoint(fixture, 'publish');
  assert.equal(published.status, 0, diagnostic(published));
  assert.match(published.stdout, /Created git tags:\r?\n- v0\.3\.0(?:\r?\n|$)/);
  assert.deepEqual(
    published.stdout.split(/\r?\n/).filter((line) => line.startsWith('New tag:')),
    [`New tag: ${currentTag}`],
  );
  assert.deepEqual(cliCalls(fixture), [['exec', 'changeset', 'git-tag']]);
  assert.equal(git(fixture.cwd, ['tag', '--list', currentTag]), currentTag);
  assert.deepEqual(requestFiles(fixture), [requestFilename]);
  assert.deepEqual(JSON.parse(readFileSync(join(fixture.runnerTemp, requestFilename), 'utf8')), {
    tag: currentTag,
    repository,
  });

  fixture.state.tag = true;
  fixture.state.release = true;
  const verified = await runEntrypoint(fixture, 'verify');
  assert.equal(verified.status, 0, diagnostic(verified));
  assert.equal(fixture.requests.length, 4);
});

test('an unchanged historical version never backfills missing remote artifacts', async (t) => {
  const fixture = await createFixture(t, { previousVersion: '0.2.0', version: '0.2.0' });
  const result = await runEntrypoint(fixture, 'publish');
  assert.equal(result.status, 0, diagnostic(result));
  assertNoMarker(result);
  assertNoPublication(fixture);
  assert.deepEqual(fixture.requests, []);
});

test('an already published version is an idempotent no-op', async (t) => {
  const fixture = await createFixture(t);
  fixture.state.tag = true;
  fixture.state.release = true;
  const result = await runEntrypoint(fixture, 'publish');
  assert.equal(result.status, 0, diagnostic(result));
  assertNoMarker(result);
  assertNoPublication(fixture);
  assert.equal(fixture.requests.length, 2);
});

for (const partial of [
  { name: 'remote tag without its Release', tag: true, release: false },
  { name: 'remote Release without its tag', tag: false, release: true },
]) {
  test(`${partial.name} rejects the partial remote state`, async (t) => {
    const fixture = await createFixture(t);
    fixture.state.tag = partial.tag;
    fixture.state.release = partial.release;
    const result = await runEntrypoint(fixture, 'publish');
    assert.notEqual(result.status, 0, diagnostic(result));
    assert.match(result.stderr, /partial remote state/i);
    assert.match(result.stderr, /manual recovery/i);
    assertNoMarker(result);
    assertNoPublication(fixture);
  });
}

test('a Changesets CLI failure prevents the publication handoff', async (t) => {
  const fixture = await createFixture(t);
  fixture.env.FAKE_CHANGESET_BEHAVIOR = 'failure';
  const result = await runEntrypoint(fixture, 'publish');
  assert.notEqual(result.status, 0, diagnostic(result));
  assert.match(result.stderr, /Changesets CLI failed \(exit 23\)/);
  assertNoMarker(result);
  assert.deepEqual(requestFiles(fixture), []);
});

test('CLI success without the expected local tag prevents the publication handoff', async (t) => {
  const fixture = await createFixture(t);
  fixture.env.FAKE_CHANGESET_BEHAVIOR = 'missing-tag';
  const result = await runEntrypoint(fixture, 'publish');
  assert.notEqual(result.status, 0, diagnostic(result));
  assert.match(result.stderr, /did not create local tag v0\.3\.0/);
  assertNoMarker(result);
  assert.deepEqual(requestFiles(fixture), []);
});

test('post-action verification rejects a missing remote tag', async (t) => {
  const fixture = await publishForVerification(t);
  fixture.state.release = true;
  const result = await runEntrypoint(fixture, 'verify');
  assert.notEqual(result.status, 0, diagnostic(result));
  assert.match(result.stderr, /remote tag v0\.3\.0 is missing/);
});

test('post-action verification rejects a missing GitHub Release', async (t) => {
  const fixture = await publishForVerification(t);
  fixture.state.tag = true;
  const result = await runEntrypoint(fixture, 'verify');
  assert.notEqual(result.status, 0, diagnostic(result));
  assert.match(result.stderr, /GitHub Release v0\.3\.0 is missing/);
});

test('post-action verification rejects an API failure without exposing its body', async (t) => {
  const fixture = await publishForVerification(t);
  fixture.state.tag = true;
  fixture.state.release = true;
  fixture.state.tagStatus = 500;
  const result = await runEntrypoint(fixture, 'verify');
  assert.notEqual(result.status, 0, diagnostic(result));
  assert.match(result.stderr, /remote tag lookup failed \(HTTP 500\)/);
});

test('post-action verification without a request is a no-op', async (t) => {
  const fixture = await createFixture(t);
  const result = await runEntrypoint(fixture, 'verify');
  assert.equal(result.status, 0, diagnostic(result));
  assertNoMarker(result);
  assertNoPublication(fixture);
  assert.deepEqual(fixture.requests, []);
});
