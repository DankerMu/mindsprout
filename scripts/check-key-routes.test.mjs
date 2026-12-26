import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const gate = fileURLToPath(new URL('./check-docs.mjs', import.meta.url));
const inventory = `verification:
  key_api_routes:
    - {path: "/api/admin/*", status: covered by smoke/api.hurl}
    - {path: "/api/healthz", status: covered by smoke/health.hurl}
    - {path: "/api/maps/{id}", status: covered by smoke/api.hurl}
    - {path: "/api/tomorrow", status: pending}
  key_ui_paths:
    - {path: "/", status: covered by e2e/smoke.spec.ts}
    - {path: "/maps/[id]", status: covered by e2e/smoke.spec.ts}
    - {path: "/admin", status: covered by e2e/smoke.spec.ts}
    - {path: "/register", status: covered by e2e/account-auth.spec.ts}
    - {path: "/later", status: pending}
`;
const requests = `GET {{base_url}}/api/admin/users
POST {{base_url}}/api/admin/users/{{user}}/reset
GET {{base_url}}/api/admin/users/details
GET {{base_url}}/api/admin/users/summary
GET {{base_url}}/api/maps/abc?before=1
GET {{base_url}}/api/healthz`;
const walk = `const routes = [{path: '/'}, {path: '/maps/[id]'}];
for (const route of routes) await page.goto(route.path);
await adminPage.goto('/admin');`;
const editorWalk = `const routes = [{path: '/'}, {path: '/maps/[id]', map: EDITOR_MAP}];
for (const route of routes) {
  const map = route.map ? { ...route.map, id: randomUUID() } : undefined;
  const path = map ? \`/maps/\${map.id}\` : route.path;
  await page.goto(path);
}
await adminPage.goto('/admin');`;

function run(t, changes) {
  const cwd = mkdtempSync(join(tmpdir(), 'key-routes-'));
  t.after(() => rmSync(cwd, { recursive: true }));
  const files = {
    'docs/.docgate.json': '{}',
    'constraints.yaml': inventory,
    'smoke/api.hurl': requests,
    'smoke/health.hurl': 'GET {{base_url}}/api/healthz',
    'e2e/smoke.spec.ts': walk,
    'e2e/account-auth.spec.ts': "throw Error('do not execute'); await page.goto('/register');",
    ...changes,
  };
  const admin = ['users', 'users/[id]/reset', 'users/details', '[id]/summary'];
  const api = ['maps/[id]', 'tomorrow', 'healthz', ...admin.map((p) => 'admin/' + p)];
  for (const path of api) files[`src/app/api/${path}/route.ts`] = '';
  for (const path of ['', 'maps/[id]', 'admin', 'register', 'later'])
    files[`src/app/${path}/page.tsx`] = '';
  for (const [path, text] of Object.entries(files)) {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    if (text === null) symlinkSync('api.hurl', file);
    else if (text !== undefined) writeFileSync(file, text);
  }
  return spawnSync(process.execPath, [gate], { cwd, encoding: 'utf8' });
}

test('the documentation gate accepts matching routes and pending declarations', (t) => {
  for (const source of [walk, editorWalk]) {
    const result = run(t, { 'e2e/smoke.spec.ts': source });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /7 API routes, 5 pages/);
  }
});

const smoke = 'e2e/smoke.spec.ts';
const editor = '/maps/[id]';
const reset = '/api/admin/users/{id}/reset';
const traversal = inventory.replace('health.hurl', '../smoke/api.hurl');
const mention = walk.replace('await adminPage', "page.screenshot({path:'/admin'}); // adminPage");
for (const [reason, path, file, value] of [
  ['fixed editor', editor, smoke, editorWalk.replace('`/maps/${map.id}`', "'/maps/foo'")],
  ['fixed fallback', '/: no visit', smoke, editorWalk.replace('route.path', "'/login'")],
  ['missing map', editor, smoke, editorWalk.replace(', map: EDITOR_MAP', '')],
  ['fake map', editor, smoke, editorWalk.replace('route.map ?', 'null ?')],
  ['unrelated variable', editor, smoke, editorWalk.replace(/const path = .+/, "const path = '/';")],
  ['wrong loop item', editor, smoke, walk.replace('route of', 'other of')],
  ['missing handler entry', '/api/new', 'src/app/api/new/route.ts', ''],
  ['missing page entry', '/new', 'src/app/new/page.tsx', ''],
  ['wildcard sibling', reset, 'smoke/api.hurl', requests.replace('POST', '# POST')],
  ['wrong file', '/api/healthz', 'smoke/health.hurl', '# GET {{base_url}}/api/healthz'],
  ['body line', '/api/healthz', 'smoke/health.hurl', '```\nGET {{base_url}}/api/healthz\n```'],
  ['missing file', '/api/healthz', 'smoke/health.hurl', undefined],
  ['symlink', '/api/healthz', 'smoke/health.hurl', null],
  ['traversal', '/api/healthz', 'constraints.yaml', traversal],
  ['stale pending entry', '/next', 'constraints.yaml', inventory.replace('/later', '/next')],
  ['duplicate', '/admin', 'constraints.yaml', inventory.replace('/later', '/admin')],
  ['bad inventory', 'key_ui_paths', 'constraints.yaml', inventory.replace('key_ui_paths', 'typo')],
  ['syntax error', '/register', 'e2e/account-auth.spec.ts', "await page.goto('/register'"],
  ['unknown status', '/api/tomorrow', 'constraints.yaml', inventory.replace('pending', 'unknown')],
  ['page mention only', '/admin', smoke, mention],
  ['missing route row', editor, smoke, walk.replace(editor, '/other')],
  ['unused route table', editor, smoke, walk.replace('page.goto', 'page.log')],
  ['unrelated method', '/admin', smoke, walk.replace('adminPage', 'slides')],
  ['static sibling', '/api/maps/{id}', 'src/app/api/maps/abc/route.ts', ''],
]) {
  test(`the documentation gate names the path on ${reason}`, (t) => {
    const result = run(t, { [file]: value });
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(path), result.stderr);
  });
}
