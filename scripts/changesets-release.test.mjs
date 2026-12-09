import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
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
import { parseDocument } from 'yaml';

const scriptPath = fileURLToPath(new URL('./changesets-release.mjs', import.meta.url));
const workflowPath = fileURLToPath(new URL('../.github/workflows/release.yml', import.meta.url));
const currentVersion = '0.3.0';
const nextVersion = '0.4.0';
const currentTag = `v${currentVersion}`;
const versionBranch = 'changeset-release/main';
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

function createRepository(root, versions) {
  const directory = join(root, 'repository');
  mkdirSync(directory);
  git(directory, ['init', '--quiet']);
  git(directory, ['config', 'user.email', 'release-fixture@example.invalid']);
  git(directory, ['config', 'user.name', 'Release Fixture']);
  for (const version of versions) {
    writeVersion(directory, version);
    git(directory, ['add', 'package.json']);
    git(directory, ['commit', '--quiet', '--allow-empty', '-m', `Version ${version}`]);
  }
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
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_PNPM_LOG, JSON.stringify(args) + '\\n');
if (args.join(' ') === 'changeset version') {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
  manifest.version = ${JSON.stringify(nextVersion)};
  writeFileSync('package.json', JSON.stringify(manifest, null, 2) + '\\n');
  console.log('Changesets CLI 3.0.3 fixture');
  process.exit(0);
}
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

async function createReleaseIfRequested(request, response, state, createdReleases, releasesPath) {
  if (request.method !== 'POST' || !state.allowReleaseCreation || request.url !== releasesPath) {
    return false;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const { tag_name: tagName } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  createdReleases.push(tagName);
  state.release = true;
  response.writeHead(201, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ tag_name: tagName }));
  return true;
}

function fixtureArtifactPresent(state, kind, tag) {
  if (kind !== 'tag' || !state.bareRepository) return state[kind];
  const lookup = spawnSync(
    'git',
    ['--git-dir', state.bareRepository, 'show-ref', '--verify', '--quiet', `refs/tags/${tag}`],
    { stdio: 'ignore' },
  );
  return lookup.status === 0;
}

async function createFixture(t, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'changesets-release-'));
  const versions = options.versions ?? [
    options.previousVersion ?? '0.2.0',
    options.version ?? currentVersion,
  ];
  const version = versions.at(-1);
  const tag = `v${version}`;
  const state = {
    tag: false,
    release: false,
    tagStatus: null,
    releaseStatus: null,
    bareRepository: null,
    allowReleaseCreation: options.workflow === true,
  };
  const requests = [];
  const createdReleases = [];
  const tagPath = `/repos/${repository}/git/ref/tags/${tag}`;
  const releasePath = `/repos/${repository}/releases/tags/${tag}`;
  const releasesPath = `/repos/${repository}/releases`;
  const server = createServer(async (request, response) => {
    requests.push({ method: request.method, url: request.url });
    if (await createReleaseIfRequested(request, response, state, createdReleases, releasesPath)) {
      return;
    }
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
    const present = fixtureArtifactPresent(state, kind, tag);
    const status = state[`${kind}Status`] ?? (present ? 200 : 404);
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

  const cwd = createRepository(root, versions);
  if (options.workflow === true) {
    mkdirSync(join(cwd, 'scripts'));
    copyFileSync(scriptPath, join(cwd, 'scripts', 'changesets-release.mjs'));
    git(cwd, ['add', 'scripts/changesets-release.mjs']);
  }
  if (options.remainingChangeset === true) {
    mkdirSync(join(cwd, '.changeset'));
    writeFileSync(
      join(cwd, '.changeset', 'remaining.md'),
      '---\n"release-fixture": patch\n---\n\nRemaining fixture change.\n',
    );
    git(cwd, ['add', '.changeset/remaining.md']);
  }
  if (options.workflow === true || options.remainingChangeset === true) {
    git(cwd, ['commit', '--quiet', '--amend', '--no-edit']);
  }
  const eventCommit = git(cwd, ['rev-parse', 'HEAD']);
  const runnerTemp = join(root, 'runner-temp');
  mkdirSync(runnerTemp);
  const fakePnpm = installFakePnpm(root);
  const env = {
    ...process.env,
    PATH: `${fakePnpm.bin}${delimiter}${process.env.PATH}`,
    FAKE_PNPM_LOG: fakePnpm.log,
    FAKE_CHANGESET_BEHAVIOR: 'success',
    EXPECTED_TAG: tag,
    RUNNER_TEMP: runnerTemp,
    GITHUB_RUN_ID: runId,
    GITHUB_RUN_ATTEMPT: runAttempt,
    GITHUB_SHA: eventCommit,
    GITHUB_REPOSITORY: repository,
    GITHUB_TOKEN: dummyToken,
    GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`,
  };
  return { root, cwd, env, fakePnpm, requests, runnerTemp, state, tag, createdReleases };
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

function assertNoPublication(fixture, expectedCliCalls = []) {
  assert.deepEqual(cliCalls(fixture), expectedCliCalls);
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

function readReleaseWorkflow() {
  const document = parseDocument(readFileSync(workflowPath, 'utf8'));
  assert.deepEqual(document.errors, []);
  return document.toJS();
}

function releaseActionStep(workflow) {
  const step = workflow.jobs.release.steps.find((candidate) =>
    candidate.uses?.startsWith('changesets/action@'),
  );
  assert.ok(step, 'Release workflow has no Changesets action step');
  return step;
}

function postActionVerificationStep(workflow) {
  return workflow.jobs.release.steps.find(
    (step) => step.name === 'Verify remote release publication',
  );
}

function runWorkflowProcess(fixture, executable, args) {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      { cwd: fixture.cwd, env: fixture.env, encoding: 'utf8', timeout: 10_000 },
      (error, stdout, stderr) => {
        if (error && (typeof error.code !== 'number' || error.signal || error.killed)) {
          reject(error);
          return;
        }
        const output = `${stdout}\n${stderr}`;
        assert.ok(!output.includes(dummyToken), 'Workflow output leaked the credential');
        assert.ok(!output.includes(apiErrorBody), 'Workflow output leaked an API error body');
        resolve({ status: error?.code ?? 0, stdout, stderr });
      },
    );
  });
}

function runWorkflowCommand(fixture, command) {
  return runWorkflowProcess(fixture, '/bin/sh', ['-c', command]);
}

async function runPublishBranch(fixture, command) {
  const publish = await runWorkflowCommand(fixture, command);
  const pushedTags = [];
  if (publish.status !== 0) return { publish, pushedTags, actionFailure: publish };
  if (!/New tag:/.test(publish.stdout)) return { publish, pushedTags, actionFailure: null };

  const marker = publish.stdout.match(/^New tag:[ \t]*(\S+)[ \t]*\r?$/m);
  if (!marker) {
    return {
      publish,
      pushedTags,
      actionFailure: new Error('Action could not parse the New tag marker'),
    };
  }
  const tag = marker[1];
  const pushed = await runWorkflowProcess(fixture, 'git', [
    'push',
    'origin',
    `refs/tags/${tag}:refs/tags/${tag}`,
  ]);
  if (pushed.status !== 0) return { publish, pushedTags, actionFailure: pushed };

  pushedTags.push(tag);
  const response = await fetch(`${fixture.env.GITHUB_API_URL}/repos/${repository}/releases`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${dummyToken}`,
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ tag_name: tag, name: tag }),
  });
  await response.arrayBuffer();
  const actionFailure = response.ok
    ? null
    : new Error(`Release creation failed (${response.status})`);
  return { publish, pushedTags, actionFailure };
}

async function runVersionBranch(fixture, actionStep) {
  const switched = await runWorkflowProcess(fixture, 'git', [
    'switch',
    '-C',
    versionBranch,
    fixture.env.GITHUB_SHA,
  ]);
  assert.equal(switched.status, 0, diagnostic(switched));

  const version = await runWorkflowCommand(fixture, actionStep.with.version);
  assert.equal(version.status, 0, diagnostic(version));

  const staged = await runWorkflowProcess(fixture, 'git', ['add', '--all']);
  assert.equal(staged.status, 0, diagnostic(staged));
  const committed = await runWorkflowProcess(fixture, 'git', [
    'commit',
    '--quiet',
    '-m',
    actionStep.with.commit,
  ]);
  assert.equal(committed.status, 0, diagnostic(committed));
  const pushed = await runWorkflowProcess(fixture, 'git', [
    'push',
    'origin',
    `refs/heads/${versionBranch}:refs/heads/${versionBranch}`,
  ]);
  assert.equal(pushed.status, 0, diagnostic(pushed));
  return version;
}

function assertVersionBranchTransition(outcome) {
  const { fixture, bareRepository, version } = outcome;
  assert.ok(version, 'Changesets action did not execute its version branch');
  assert.equal(version.status, 0, diagnostic(version));
  const eventCommit = fixture.env.GITHUB_SHA;
  const head = git(fixture.cwd, ['rev-parse', 'HEAD']);
  assert.equal(git(fixture.cwd, ['branch', '--show-current']), versionBranch);
  assert.notEqual(head, eventCommit);
  assert.equal(git(fixture.cwd, ['rev-parse', 'HEAD^1']), eventCommit);
  assert.equal(
    JSON.parse(readFileSync(join(fixture.cwd, 'package.json'), 'utf8')).version,
    nextVersion,
  );
  assert.equal(git(bareRepository, ['rev-parse', `refs/heads/${versionBranch}`]), head);
}

async function runWorkflow(t, options = {}) {
  const fixture = await createFixture(t, { ...options, workflow: true });
  const bareRepository = join(fixture.root, 'origin.git');
  git(fixture.root, ['init', '--quiet', '--bare', bareRepository]);
  git(fixture.cwd, ['remote', 'add', 'origin', bareRepository]);
  fixture.state.bareRepository = bareRepository;
  if (options.eventArtifactsPresent === true) {
    git(fixture.cwd, ['push', 'origin', `${fixture.env.GITHUB_SHA}:refs/tags/${fixture.tag}`]);
    fixture.state.release = true;
  }

  const workflow = readReleaseWorkflow();
  options.mutateWorkflow?.(workflow);
  const actionStep = releaseActionStep(workflow);
  let publication = { publish: null, pushedTags: [], actionFailure: null };
  let version = null;
  if (options.remainingChangeset === true) {
    version = await runVersionBranch(fixture, actionStep);
  } else {
    publication = await runPublishBranch(fixture, actionStep.with.publish);
  }
  const { publish, pushedTags, actionFailure } = publication;

  const verificationStep = postActionVerificationStep(workflow);
  let verify = null;
  if (!actionFailure && verificationStep) {
    verify = await runWorkflowCommand(fixture, verificationStep.run);
  }
  return { fixture, bareRepository, publish, pushedTags, verify, version };
}

function assertWorkflowRelease(outcome) {
  const { fixture, bareRepository, publish, pushedTags, verify } = outcome;
  assert.ok(publish, 'Changesets action did not execute its publish branch');
  assert.equal(publish.status, 0, diagnostic(publish));
  assert.ok(verify, 'Release workflow omitted post-action verification');
  assert.equal(verify.status, 0, diagnostic(verify));
  assert.deepEqual(pushedTags, [fixture.tag]);
  const bareTags = git(bareRepository, ['tag', '--list']).split(/\r?\n/).filter(Boolean);
  assert.deepEqual(bareTags, [fixture.tag]);
  assert.deepEqual(fixture.createdReleases, [fixture.tag]);
  assert.deepEqual(
    fixture.requests.filter((request) => request.method === 'POST'),
    [{ method: 'POST', url: `/repos/${repository}/releases` }],
  );
}

test('release concurrency retains pending runs without cancelling active publication', () => {
  const workflow = readReleaseWorkflow();
  assert.equal(typeof workflow.concurrency, 'object');
  assert.equal(workflow.concurrency.group, 'release-${{ github.ref }}');
  assert.equal(workflow.concurrency.queue, 'max');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
});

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

test('post-action verification without a request is a no-op for an unchanged version', async (t) => {
  const fixture = await createFixture(t, {
    previousVersion: currentVersion,
    version: currentVersion,
  });
  const result = await runEntrypoint(fixture, 'verify');
  assert.equal(result.status, 0, diagnostic(result));
  assertNoMarker(result);
  assertNoPublication(fixture);
  assert.deepEqual(fixture.requests, []);
});

test('post-action verification without a request rejects an unpublished version bump', async (t) => {
  const fixture = await createFixture(t);
  const result = await runEntrypoint(fixture, 'verify');
  assert.notEqual(result.status, 0, diagnostic(result));
  assert.match(result.stderr, /remote tag v0\.3\.0 is missing/);
  assert.match(result.stderr, /GitHub Release v0\.3\.0 is missing/);
  assertNoMarker(result);
  assertNoPublication(fixture);
  assert.equal(fixture.requests.length, 2);
});

test('post-action verification without a request accepts a published version bump', async (t) => {
  const fixture = await createFixture(t);
  fixture.state.tag = true;
  fixture.state.release = true;
  const result = await runEntrypoint(fixture, 'verify');
  assert.equal(result.status, 0, diagnostic(result));
  assert.match(result.stdout, /Verified remote tag and GitHub Release: v0\.3\.0/);
  assertNoPublication(fixture);
  assert.equal(fixture.requests.length, 2);
});

test('a rollback to a historical version is rejected before publication', async (t) => {
  const fixture = await createFixture(t, { versions: ['0.2.0', '0.3.0', '0.2.0'] });
  const result = await runEntrypoint(fixture, 'publish');
  assert.notEqual(result.status, 0, diagnostic(result));
  assert.match(result.stderr, /historical|rollback/i);
  assert.match(result.stderr, /owner|manual/i);
  assertNoMarker(result);
  assertNoPublication(fixture);
  assert.deepEqual(fixture.requests, []);
});

test('the configured action handoff creates and verifies exactly one remote release', async (t) => {
  const outcome = await runWorkflow(t);
  assertWorkflowRelease(outcome);
  assert.match(outcome.verify.stdout, /Verified remote tag and GitHub Release: v0\.3\.0/);
});

test('the workflow success assertion rejects a markerless publish command', async (t) => {
  const outcome = await runWorkflow(t, {
    mutateWorkflow(workflow) {
      releaseActionStep(workflow).with.publish = 'pnpm exec changeset git-tag';
    },
  });
  assert.equal(outcome.publish.status, 0, diagnostic(outcome.publish));
  assert.deepEqual(outcome.pushedTags, []);
  assert.deepEqual(outcome.fixture.createdReleases, []);
  assert.notEqual(outcome.verify.status, 0, diagnostic(outcome.verify));
  assert.match(outcome.verify.stderr, /remote tag v0\.3\.0 is missing/);
  assert.throws(() => assertWorkflowRelease(outcome));
});

test('the workflow success assertion rejects an omitted verification step', async (t) => {
  const outcome = await runWorkflow(t, {
    mutateWorkflow(workflow) {
      workflow.jobs.release.steps = workflow.jobs.release.steps.filter(
        (step) => step.name !== 'Verify remote release publication',
      );
    },
  });
  assert.equal(outcome.publish.status, 0, diagnostic(outcome.publish));
  assert.equal(outcome.verify, null);
  assert.deepEqual(outcome.pushedTags, [currentTag]);
  assert.deepEqual(outcome.fixture.createdReleases, [currentTag]);
  assert.throws(() => assertWorkflowRelease(outcome), /omitted post-action verification/);
});

test('post-action verification after runVersion is a no-op for an unchanged event', async (t) => {
  const outcome = await runWorkflow(t, {
    previousVersion: currentVersion,
    version: currentVersion,
    remainingChangeset: true,
  });
  assertVersionBranchTransition(outcome);
  assert.equal(outcome.publish, null);
  assert.equal(outcome.verify.status, 0, diagnostic(outcome.verify));
  assertNoMarker(outcome.verify);
  assertNoPublication(outcome.fixture, [['changeset', 'version']]);
  assert.deepEqual(outcome.fixture.requests, []);
  assert.deepEqual(outcome.pushedTags, []);
  assert.deepEqual(outcome.fixture.createdReleases, []);
});

test('post-action verification after runVersion rejects missing event artifacts', async (t) => {
  const outcome = await runWorkflow(t, { remainingChangeset: true });
  assertVersionBranchTransition(outcome);
  assert.equal(outcome.publish, null);
  assertNoPublication(outcome.fixture, [['changeset', 'version']]);
  assert.notEqual(outcome.verify.status, 0, diagnostic(outcome.verify));
  assert.match(outcome.verify.stderr, /remote tag v0\.3\.0 is missing/);
  assert.match(outcome.verify.stderr, /GitHub Release v0\.3\.0 is missing/);
  assert.ok(!outcome.verify.stderr.includes(`v${nextVersion}`), diagnostic(outcome.verify));
  assert.deepEqual(
    outcome.fixture.requests.map((request) => request.url).sort(),
    [
      `/repos/${repository}/git/ref/tags/${currentTag}`,
      `/repos/${repository}/releases/tags/${currentTag}`,
    ].sort(),
  );
  assert.deepEqual(outcome.pushedTags, []);
  assert.deepEqual(outcome.fixture.createdReleases, []);
  assert.throws(() => assertWorkflowRelease(outcome));
});

test('post-action verification after runVersion accepts existing event artifacts', async (t) => {
  const outcome = await runWorkflow(t, {
    remainingChangeset: true,
    eventArtifactsPresent: true,
  });
  assertVersionBranchTransition(outcome);
  assert.equal(outcome.publish, null);
  assert.equal(outcome.verify.status, 0, diagnostic(outcome.verify));
  assert.match(outcome.verify.stdout, /Verified remote tag and GitHub Release: v0\.3\.0/);
  assertNoMarker(outcome.verify);
  assertNoPublication(outcome.fixture, [['changeset', 'version']]);
  assert.deepEqual(outcome.pushedTags, []);
  assert.deepEqual(outcome.fixture.createdReleases, []);
  assert.deepEqual(
    outcome.fixture.requests.filter((request) => request.method === 'POST'),
    [],
  );
  assert.deepEqual(
    outcome.fixture.requests.map((request) => request.url).sort(),
    [
      `/repos/${repository}/git/ref/tags/${currentTag}`,
      `/repos/${repository}/releases/tags/${currentTag}`,
    ].sort(),
  );
});
