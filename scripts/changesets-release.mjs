import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const defaultGitHubApiUrl = 'https://api.github.com';

function requiredEnvironment(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function parseVersion(source, description) {
  const manifest = JSON.parse(source);
  if (typeof manifest.version !== 'string' || !manifest.version) {
    throw new Error(`${description} has no package version`);
  }
  return manifest.version;
}

function packageVersionAt(revision) {
  const description = `${revision}:package.json`;
  const result = spawnSync('git', ['show', description], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) throw new Error('Could not run Git to read the package version');
  if (result.status !== 0) throw new Error(`Could not read ${description}`);
  return parseVersion(result.stdout, description);
}

function newVersion() {
  const eventCommit = requiredEnvironment('GITHUB_SHA');
  const firstParent = `${eventCommit}^1`;
  const version = packageVersionAt(eventCommit);
  if (version === packageVersionAt(firstParent)) return null;

  const versionLine = `  "version": ${JSON.stringify(version)}`;
  const result = spawnSync(
    'git',
    ['log', '--first-parent', '--format=%H', `-S${versionLine}`, firstParent, '--', 'package.json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  if (result.error) throw new Error('Could not run Git to inspect first-parent package history');
  if (result.status !== 0) throw new Error('Could not inspect first-parent package.json history');
  if (result.stdout.trim()) {
    throw new Error(
      `Version ${version} is a historical rollback already present in first-parent package.json history; explicit owner/manual recovery is required`,
    );
  }
  return version;
}

function publicationRequestPath() {
  const runId = requiredEnvironment('GITHUB_RUN_ID');
  const runAttempt = requiredEnvironment('GITHUB_RUN_ATTEMPT');
  return join(requiredEnvironment('RUNNER_TEMP'), `changesets-release-${runId}-${runAttempt}.json`);
}

function artifactLabel(kind) {
  return kind === 'tag' ? 'remote tag' : 'GitHub Release';
}

function artifactUrl(repository, tag, kind) {
  const apiUrl = (process.env.GITHUB_API_URL || defaultGitHubApiUrl).replace(/\/+$/, '');
  const repositoryPath = repository.split('/').map(encodeURIComponent).join('/');
  const artifactPath = kind === 'tag' ? 'git/ref/tags' : 'releases/tags';
  return `${apiUrl}/repos/${repositoryPath}/${artifactPath}/${encodeURIComponent(tag)}`;
}

async function discardBody(response) {
  await response.body?.cancel().catch(() => undefined);
}

async function remoteArtifactExists(repository, tag, kind) {
  const label = artifactLabel(kind);
  let response;
  try {
    response = await fetch(artifactUrl(repository, tag, kind), {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${requiredEnvironment('GITHUB_TOKEN')}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
  } catch {
    throw new Error(`${label} lookup failed (network error)`);
  }

  try {
    if (response.status === 404) return false;
    if (!response.ok) throw new Error(`${label} lookup failed (HTTP ${response.status})`);
    return true;
  } finally {
    await discardBody(response);
  }
}

function remoteState(repository, tag) {
  return Promise.all([
    remoteArtifactExists(repository, tag, 'tag'),
    remoteArtifactExists(repository, tag, 'release'),
  ]);
}

function hasLocalTag(tag) {
  const result = spawnSync('git', ['show-ref', '--verify', '--quiet', `refs/tags/${tag}`], {
    stdio: 'ignore',
  });
  if (result.error) throw new Error('Could not run Git to inspect the local tag');
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`Could not inspect local tag ${tag} (exit ${result.status})`);
  }
  return result.status === 0;
}

function createLocalTag(tag) {
  const result = spawnSync('pnpm', ['exec', 'changeset', 'git-tag'], { stdio: 'inherit' });
  if (result.error) throw new Error('Changesets CLI could not be started');
  if (result.signal) throw new Error(`Changesets CLI failed (signal ${result.signal})`);
  if (result.status !== 0) throw new Error(`Changesets CLI failed (exit ${result.status})`);
  if (!hasLocalTag(tag)) throw new Error(`Changesets CLI did not create local tag ${tag}`);
}

async function publish() {
  const version = newVersion();
  if (version === null) return;

  const tag = `v${version}`;
  const repository = requiredEnvironment('GITHUB_REPOSITORY');
  const [tagExists, releaseExists] = await remoteState(repository, tag);
  if (tagExists && releaseExists) return;
  if (tagExists !== releaseExists) {
    throw new Error(
      `Cannot publish ${tag}: partial remote state (tag present: ${tagExists}, Release present: ${releaseExists}); manual recovery is required`,
    );
  }

  if (!hasLocalTag(tag)) createLocalTag(tag);
  const request = `${JSON.stringify({ tag, repository })}\n`;
  writeFileSync(publicationRequestPath(), request, 'utf8');
  process.stdout.write(`New tag: ${tag}\n`);
}

function verificationProblem(kind, tag, result) {
  const label = artifactLabel(kind);
  if (result.status === 'rejected') return result.reason.message;
  if (!result.value) return `${label} ${tag} is missing after publication`;
  return null;
}

async function verify() {
  const path = publicationRequestPath();
  let tag;
  let repository;
  if (existsSync(path)) {
    ({ tag, repository } = JSON.parse(readFileSync(path, 'utf8')));
  } else {
    const version = newVersion();
    if (version === null) return;
    tag = `v${version}`;
    repository = requiredEnvironment('GITHUB_REPOSITORY');
  }

  const results = await Promise.allSettled([
    remoteArtifactExists(repository, tag, 'tag'),
    remoteArtifactExists(repository, tag, 'release'),
  ]);
  const problems = [
    verificationProblem('tag', tag, results[0]),
    verificationProblem('release', tag, results[1]),
  ].filter(Boolean);
  if (problems.length > 0) {
    throw new Error(`Release verification failed: ${problems.join('; ')}`);
  }
  process.stdout.write(`Verified remote tag and GitHub Release: ${tag}\n`);
}

try {
  const mode = process.argv[2];
  if (mode === 'publish') await publish();
  else if (mode === 'verify') await verify();
  else throw new Error('Usage: node scripts/changesets-release.mjs publish|verify');
} catch (error) {
  const message = error instanceof Error ? error.message : 'Unknown release failure';
  process.stderr.write(`changesets-release: ${message}\n`);
  process.exitCode = 1;
}
