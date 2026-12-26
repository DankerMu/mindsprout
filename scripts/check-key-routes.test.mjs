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
  for (const path of [
    'admin/users',
    'admin/users/[id]/reset',
    'admin/users/details',
    'admin/[id]/summary',
    'maps/[id]',
    'tomorrow',
    'healthz',
  ])
    files[`src/app/api/${path}/route.ts`] = '';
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
  const result = run(t, {});
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /7 API routes, 5 pages/);
});

for (const [reason, path, file, value] of [
  ['missing handler entry', '/api/new', 'src/app/api/new/route.ts', ''],
  ['missing page entry', '/new', 'src/app/new/page.tsx', ''],
  [
    'wildcard sibling',
    '/api/admin/users/{id}/reset',
    'smoke/api.hurl',
    requests.replace('POST', '# POST'),
  ],
  ['wrong file', '/api/healthz', 'smoke/health.hurl', '# GET {{base_url}}/api/healthz'],
  ['body line', '/api/healthz', 'smoke/health.hurl', '```\nGET {{base_url}}/api/healthz\n```'],
  ['missing file', '/api/healthz', 'smoke/health.hurl', undefined],
  ['symlink', '/api/healthz', 'smoke/health.hurl', null],
  [
    'traversal',
    '/api/healthz',
    'constraints.yaml',
    inventory.replace('health.hurl', '../smoke/api.hurl'),
  ],
  ['stale pending entry', '/next', 'constraints.yaml', inventory.replace('/later', '/next')],
  ['duplicate', '/admin', 'constraints.yaml', inventory.replace('/later', '/admin')],
  ['bad inventory', 'key_ui_paths', 'constraints.yaml', inventory.replace('key_ui_paths', 'typo')],
  ['syntax error', '/register', 'e2e/account-auth.spec.ts', "await page.goto('/register'"],
  ['unknown status', '/api/tomorrow', 'constraints.yaml', inventory.replace('pending', 'unknown')],
  [
    'page mention only',
    '/admin',
    'e2e/smoke.spec.ts',
    walk.replace('await adminPage', "page.screenshot({path:'/admin'}); // adminPage"),
  ],
  ['missing route row', '/maps/[id]', 'e2e/smoke.spec.ts', walk.replace('/maps/[id]', '/other')],
  ['unused route table', '/maps/[id]', 'e2e/smoke.spec.ts', walk.replace('page.goto', 'page.log')],
  ['unrelated method', '/admin', 'e2e/smoke.spec.ts', walk.replace('adminPage', 'slides')],
  ['static sibling', '/api/maps/{id}', 'src/app/api/maps/abc/route.ts', ''],
]) {
  test(`the documentation gate names the path on ${reason}`, (t) => {
    const result = run(t, { [file]: value });
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(path), result.stderr);
  });
}
