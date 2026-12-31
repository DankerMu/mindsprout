import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const command = 'pnpm test:material-image';
const script = JSON.parse(read('package.json')).scripts['test:material-image'];

test('the package, daily commands and verification surfaces agree', () => {
  assert.equal(script, 'bash -p scripts/material-image.sh');
  const agents = read('AGENTS.md');
  for (const heading of ['### Daily commands', '## Verification Matrix']) {
    const section = agents.split(heading + '\n')[1].split('\n##')[0];
    assert.equal(section.split('`' + command + '`').length, 2);
  }
  const entry = parse(read('constraints.yaml')).verification.surfaces.material_image;
  assert.equal(entry.command, command);
  assert.equal(entry.required_at, 'local-image');
  assert.match(entry.evidence, /phase.*image/i);
});

const image = 'sha256:' + 'a'.repeat(64);
const host = 'unix:///var/run/docker.sock';
const inventory = 'scripts/material-image-inventory.sh';
const sandbox = 'scripts/material-image-sandbox.sh';
const cli = 'scripts/material-image.sh';
const marker = 'private-test-marker';

test('the runtime gets the launcher and separate probe built with the same policy', () => {
  const imageRecipe = read('Dockerfile');
  assert.match(imageRecipe, /FROM node AS launcher/);
  assert.match(imageRecipe, /policy\.c launch\.c -o \/out\/launch/);
  assert.match(imageRecipe, /policy\.c probe\.c -o \/out\/probe/);
  const installer = read('scripts/material-image-install.sh');
  assert.ok(imageRecipe.includes(installer.match(/^snapshot=(.+)/m)[1]));
  assert.ok(
    imageRecipe.includes(
      'libreofficekit-dev=' + installer.match(/libreoffice-writer-nogui=(\S+)/)[1],
    ),
  );
  assert.match(imageRecipe, /word\.c -ldl -o \/out\/word/);
  assert.match(
    imageRecipe,
    /FROM converter AS runtime[\s\S]+COPY --from=launcher \/out\/ \/opt\/material\//,
  );
});

test('Writer profile forbids macros, active content and external updates', () => {
  const profile = read('scripts/converter/word.c').replaceAll('\\"', '"');
  for (const name of [
    'DisableMacrosExecution',
    'DisableActiveContent',
    'BlockUntrustedRefererLinks',
  ])
    assert.ok(profile.includes(`name="${name}" oor:op="fuse"><value>true</value>`));
  // The pinned Writer.xcs defines 2 as Never. 0 means Always.
  assert.ok(profile.includes('name="Link" oor:op="fuse"><value>2</value>'));
});

test('the runtime inherits the pinned converter and verifies it offline as the app user', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /ubuntu:24\.04@sha256:[\da-f]{64} AS base/);
  assert.match(dockerfile, /FROM base AS converter[\s\S]+material-image-install\.sh/);
  assert.match(
    dockerfile,
    /FROM converter AS runtime[\s\S]+USER mindsprout\nRUN --network=none .*material-image-inventory\.sh/,
  );
  const script = read('scripts/material-image-install.sh');
  assert.match(script, /https:\/\/snapshot\.ubuntu\.com\/ubuntu\/\d{8}T\d{6}Z/);
  assert.match(script, /source --only-source --download-only/);
  assert.doesNotMatch(script, /trusted=yes|allow-unauthenticated|Verify-Peer=false/);
});

// The temporary repository has its own commit. No Docker socket or actual image is needed.
function fixture(t, mode = 'ok') {
  const cwd = mkdtempSync(join(tmpdir(), 'material-image-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const path = (file) => join(cwd, file);
  const write = (file, text) => writeFileSync(path(file), text);
  for (const dir of ['bin', 'scripts/deploy', 'tests/support/intake'])
    mkdirSync(path(dir), { recursive: true });
  write('package.json', JSON.stringify({ scripts: { 'test:material-image': script } }));
  write('scripts/deploy/commit.sh', read('scripts/deploy/commit.sh'));
  write('tests/support/intake/manifest.json', '{}');
  write('tests/support/intake/01.doc', 'synthetic');
  if (mode === 'unsafe') symlinkSync('/var/run/docker.sock', path('tests/support/intake/11.pdf'));
  if (mode === 'foreign') write('tests/support/intake/secret-file', marker);
  write(inventory, read(inventory));
  write(sandbox, read(sandbox));
  write(cli, read(cli));
  const env = { HOME: cwd, PATH: path('bin') + ':' + process.env.PATH };
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git('init', '-q');
  git('add', 'scripts', 'tests');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixtures');
  const tag = 'mindsprout-app:' + git('rev-parse', 'HEAD').slice(0, 12);
  // The driver and documents must come from that exact commit, even with ignored local files.
  write(inventory, marker);
  write(sandbox, marker);
  write('tests/support/intake/01.doc', marker);
  write('tests/support/intake/02.txt', marker);
  write('setup', 'echo ' + marker + ' >&2\n');
  writeFileSync(
    path('bin/docker'),
    `#!/bin/sh
cd "$(dirname "$0")/.." || exit 1
printf '%s\\n' "$@" >> calls
env >> docker-env
echo '${marker}' >&2
case "$5" in
  image)
    case '${mode}' in
      missing) exit 1 ;;
      wrong) echo 'linux/arm64 ${image}' ;;
      broken) echo 'linux/amd64 bad-id' ;;
      *) echo 'linux/amd64 ${image}' ;;
    esac ;;
  run)
    for arg in "$@"; do
      case "$arg" in type=bind,src=*) dir=\${arg#type=bind,src=}; dir=\${dir%%,*}; cp -R "$dir" mounted || exit 2 ;; esac
    done
    [ '${mode}' != failure ] || exit 7 ;;
  *) exit 3 ;;
esac
`,
    { mode: 0o755 },
  );
  function run(args = [], extra = {}) {
    const result = spawnSync('pnpm', ['--silent', 'test:material-image', ...args], {
      cwd,
      encoding: 'utf8',
      env: {
        ...env,
        DOCKER_CONFIG: path(marker),
        HTTPS_PROXY: marker,
        APP_SECRET: marker,
        ...extra,
      },
    });
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(marker));
    return result;
  }
  const lines = (file) => readFileSync(path(file), 'utf8').trim().split('\n');
  return { run, tag, path, lines };
}

for (const args of [[], ['inventory'], ['sandbox']]) {
  test('qualifies the pinned amd64 image offline with ' + (args[0] ?? 'all phases'), (t) => {
    const { run, path, tag, lines } = fixture(t);
    const result = run(args);
    assert.equal(result.status, 0, result.stderr);
    const phases = args.length ? args : ['inventory', 'sandbox'];
    for (const phase of phases) assert.ok(result.stdout.includes(phase + ' passed'));
    assert.ok(result.stdout.includes(image));
    const calls = lines('calls');
    const config = calls[1];
    assert.match(config, /^\/tmp\/material-image\.[a-zA-Z0-9]+\/client$/);
    const connection = ['--config', config, '--host', host];
    const mount = calls.find((a) => a.startsWith('type=bind,src='));
    assert.match(mount, /^type=bind,src=\/[^,]+\/suite,dst=\/qualification,readonly$/);
    const inspect = [
      ...connection,
      'image',
      'inspect',
      '--format',
      '{{.Os}}/{{.Architecture}} {{.Id}}',
      tag,
    ];
    const runPhase = (phase) => [
      ...connection,
      'run',
      '--rm',
      '--pull=never',
      '--platform=linux/amd64',
      '--network=none',
      '--read-only',
      '--no-healthcheck',
      '--user=10001:10001',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges',
      ...(phase === 'sandbox'
        ? ['--tmpfs', '/tmp:rw,noexec,nodev,nosuid,size=256m,mode=1777']
        : []),
      '--mount',
      mount,
      '--entrypoint=/bin/sh',
      image,
      '/qualification/' + phase + '.sh',
    ];
    assert.deepEqual(calls, [...inspect, ...phases.flatMap(runPhase)]);
    assert.equal(existsSync(config), false);
    assert.equal(existsSync(mount.split(',')[1].slice(4)), false);
    assert.ok(!lines('docker-env').some((line) => line.includes(marker)));
    for (const phase of phases)
      assert.equal(
        readFileSync(path('mounted/' + phase + '.sh'), 'utf8'),
        read('scripts/material-image-' + phase + '.sh'),
      );
    assert.equal(readFileSync(path('mounted/intake/01.doc'), 'utf8'), 'synthetic');
    assert.equal(existsSync(path('mounted/intake/02.txt')), false);
  });
}

test('unknown or extra phases and remote engines fail before Docker', (t) => {
  const { run, path } = fixture(t);
  for (const args of [['--privileged'], ['reader'], ['inventory', 'inventory']]) {
    const r = run(args);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /expected inventory/);
  }
  for (const env of [
    { DOCKER_HOST: 'ssh://remote' },
    { DOCKER_HOST: 'tcp://remote' },
    { DOCKER_CONTEXT: 'remote' },
  ]) {
    const r = run([], env);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /local/);
  }
  assert.ok(!existsSync(path('calls')));
});

test('ambient Git and shell settings cannot change the source commit or inject a prelude', (t) => {
  const { run, path, tag, lines } = fixture(t);
  const result = run([], { GIT_DIR: path('bogus'), BASH_ENV: path('setup') });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(lines('calls').includes(tag));
});

for (const [operation, reason] of [
  ['ls-tree -rz *', 'cannot read fixture tree'],
  ['cat-file *:tests/support/intake/01.doc', 'cannot read fixture blob'],
  ['ls-tree * -- scripts/material-image-inventory.sh', 'missing inventory driver'],
  ['cat-file *:scripts/material-image-inventory.sh', 'missing inventory driver'],
  ['cat-file *:scripts/material-image-sandbox.sh', 'missing sandbox driver'],
]) {
  test('missing local object stops offline qualification at ' + operation, (t) => {
    const { run, path, lines } = fixture(t);
    const git = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    symlinkSync(git, path('bin/real-git'));
    writeFileSync(
      path('bin/git'),
      `#!/bin/sh
printf '%s:%s\\n' "\${GIT_NO_LAZY_FETCH-unset}" "\${GIT_ALLOW_PROTOCOL-unset}" >> git-flags
case "$*" in
  ${operation.replaceAll(' ', '\\ ')}) echo '${marker}' >&2; exit 1 ;;
esac
exec "$(dirname "$0")/real-git" "$@"
`,
      { mode: 0o755 },
    );
    const result = run([], { GIT_NO_LAZY_FETCH: '0', GIT_ALLOW_PROTOCOL: 'ssh' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp('test:material-image: ' + reason));
    assert.deepEqual([...new Set(lines('git-flags'))], ['1:']);
    const calls = lines('calls');
    assert.equal(calls.includes('run'), false);
    assert.equal(existsSync(calls[1]), false);
  });
}

for (const [mode, message] of [
  ['missing', /missing local image/],
  ['wrong', /invalid local linux\/amd64/],
  ['broken', /invalid local linux\/amd64/],
  ['unsafe', /invalid fixture/],
  ['foreign', /invalid fixture/],
  ['failure', /inventory failed/],
]) {
  test('fails closed for ' + mode, (t) => {
    const { run, lines } = fixture(t, mode);
    const result = run([], { DOCKER_HOST: 'unix:///tmp/local.sock' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stdout, /passed/);
    const calls = lines('calls');
    assert.equal(calls[3], 'unix:///tmp/local.sock');
    assert.equal(calls.includes('run'), mode === 'failure');
    assert.ok(!calls.includes('/qualification/sandbox.sh'));
    assert.equal(existsSync(calls[1]), false);
  });
}

test('the inventory driver requires each tool and Chinese font support', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'material-driver-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const check = () => spawnSync('/bin/sh', ['-c', read(inventory)], { env: { PATH: dir } }).status;
  const tools = [
    'soffice',
    'pdfimages',
    'pdftocairo',
    'pdftotext',
    'pdftoppm',
    'pdfinfo',
    'fc-list',
  ];
  const install = (tool) =>
    writeFileSync(join(dir, tool), '#!/bin/sh\necho CJK\n', { mode: 0o755 });
  for (const tool of tools) install(tool);
  writeFileSync(
    join(dir, 'fc-match'),
    '#!/bin/sh\ncase "$3" in Noto*) echo "Noto Sans CJK SC" ;; *) echo "Liberation Sans" ;; esac\n',
    { mode: 0o755 },
  );
  // The real record check runs separately against a synthetic Linux filesystem.
  writeFileSync(join(dir, 'sh'), '#!/bin/sh\ntest "$#" = 6\n', { mode: 0o755 });
  assert.equal(check(), 0);
  for (const tool of tools) {
    rmSync(join(dir, tool));
    assert.notEqual(check(), 0);
    install(tool);
  }
  for (const tool of ['pdfimages', 'pdftocairo', 'pdftotext', 'pdftoppm', 'pdfinfo']) {
    // command -v still succeeds when the dynamic loader cannot open libpoppler.
    writeFileSync(join(dir, tool), '#!/bin/sh\nexit 127\n');
    await t.test(tool + ' cannot start', () => assert.notEqual(check(), 0));
    install(tool);
  }
  writeFileSync(join(dir, 'fc-list'), '#!/bin/sh\nexit 0\n');
  assert.notEqual(check(), 0);
  install('fc-list');
  install('fc-match');
  assert.notEqual(check(), 0);
});

test('inventory rejects missing packages, changed versions, incomplete sources and filter drift', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'material-records-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const data = 'opt/material';
  const office = 'usr/lib/libreoffice';
  const registry = office + '/share/registry/writer.xcd';
  const notice = 'usr/share/doc/writer/copyright';
  const archive = data + '/source/writer.tar.xz';
  const pkgs = 'dependency\t1\td\t1\nwriter\t2\tw\t2\n';
  const write = (name, body) => {
    const file = join(cwd, name);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, body, { mode: 0o755 });
    // The fixture's expected execute bits must not depend on the caller's umask.
    chmodSync(file, 0o755);
    return createHash('sha256').update(body).digest('hex');
  };
  const driver = read('scripts/material-image-records.sh');
  write(
    'bin/dpkg-query',
    '#!/bin/sh\nif [ "$1" = -L ]; then cat assets; else sed "s/^/installed /" installed; fi\n',
  );
  write('installed', pkgs);
  const pins = [
    write(data + '/packages.tsv', pkgs),
    write(data + '/notices.sha256', write(notice, 'notice') + '  ' + notice + '\n'),
    write(
      data + '/sources.sha512',
      createHash('sha512').update('source').digest('hex') + '  writer.tar.xz\n',
    ),
    write(registry, 'registered filters'),
  ];
  write(archive, 'source');
  const library = office + '/program/';
  const poppler = 'usr/lib/x86_64-linux-gnu/libpoppler.so.134';
  const font = 'usr/share/fonts/noto.ttc';
  const files = [
    library + 'libmswordlo.so',
    library + 'libwriterfilterlo.so',
    library + 'oosplash',
    library + 'soffice.bin',
    poppler,
  ];
  const assets = createHash('sha256');
  for (const name of files)
    assets.update(JSON.stringify([name, '', 0o111, write(name, name)]) + '\n');
  const link = poppler + '.link';
  symlinkSync('libpoppler.so.134', join(cwd, link));
  assets.update(
    JSON.stringify([
      link,
      'libpoppler.so.134',
      0o111,
      createHash('sha256').update(poppler).digest('hex'),
    ]) + '\n',
  );
  assets.update(JSON.stringify([font, '', 0o111, write(font, 'CJK')]) + '\n');
  pins.push(assets.digest('hex'));
  write(
    'assets',
    [...files, link, font]
      .map((f) => '/' + f)
      .reverse()
      .join('\n') + '\n',
  );
  write('bin/ldd', '#!/bin/sh\ncat linked\n');
  write('linked', 'libc.so.6 => /lib/libc.so.6');
  const check = () =>
    spawnSync('/bin/sh', ['-c', driver, 'records', ...pins], {
      cwd,
      env: { PATH: join(cwd, 'bin') + ':' + process.env.PATH },
    }).status;
  assert.equal(check(), 0);
  for (const [path, replacement] of [
    ['installed', pkgs.replace('dependency\t1', 'dependency\t2')],
    ['installed', pkgs.split('\n')[1]],
    [data + '/packages.tsv', ''],
    [registry, 'missing DOCX import'],
    [library + 'libmswordlo.so', ''],
    [library + 'libwriterfilterlo.so', ''],
    [library + 'libwriterfilterlo.so', 'different filter'],
    [poppler, 'different library'],
    [font, 'different font'],
    ['linked', 'libX11.so.6 => not found'],
    [notice, 'wrong notice'],
    [archive, 'wrong source'],
    [data + '/sources.sha512', ''],
    [data + '/notices.sha256', ''],
  ]) {
    const original = readFileSync(join(cwd, path));
    write(path, replacement);
    await t.test(path + ' changed to ' + replacement.trim(), () => assert.notEqual(check(), 0));
    write(path, original);
  }
  for (const name of [library + 'oosplash', library + 'soffice.bin', poppler]) {
    const path = join(cwd, name);
    if (name !== poppler) {
      chmodSync(path, 0o644);
      await t.test(name + ' not executable', () => assert.notEqual(check(), 0));
    }
    rmSync(path);
    await t.test(name + ' missing', () => assert.notEqual(check(), 0));
    write(name, name);
  }
  rmSync(join(cwd, link));
  symlinkSync('./libpoppler.so.134', join(cwd, link));
  await t.test('link target changed', () => assert.notEqual(check(), 0));
  rmSync(join(cwd, link));
  symlinkSync('libpoppler.so.134', join(cwd, link));
  assert.equal(check(), 0);
});
