import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import ts from 'typescript';
import { parse } from 'yaml';

// Only regular files with a direct, non-symlinked parent qualify as evidence.
function read(file) {
  if (!lstatSync(dirname(file)).isDirectory() || !lstatSync(file).isFile())
    throw Error(`expected a regular file at ${file}`);
  return readFileSync(file, 'utf8');
}

function discover(directory, path, routes) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = directory + '/' + entry.name;
    if (entry.isSymbolicLink()) throw Error(`unexpected symlink at ${file}`);
    if (entry.isDirectory()) {
      const group = /^\(.+\)$/.test(entry.name);
      discover(file, group ? path : path + '/' + entry.name, routes);
    } else if (entry.name === 'page.tsx') routes.pages.push(path || '/');
    else if (entry.name === 'route.ts' && /^\/api(?:\/|$)/.test(path))
      routes.api.push(path.replace(/\[([^/\]]+)\]/g, '{$1}'));
  }
}

function literal(node) {
  if (node && ts.isStringLiteralLike(node)) return node.text.split(/[?#]/)[0];
}

function pageNavigation(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
  const { expression, name } = node.expression;
  if (name.text === 'goto' && /^(?:page|\w+Page)$/.test(expression.text)) return node.arguments[0];
}

// Accept the two smoke walk forms only. A variable named path may point anywhere.
function walkForm(target) {
  const loop = ts.findAncestor(target, ts.isForOfStatement);
  const header = 'for (const route of routes)';
  if (loop?.parent !== target.getSourceFile() || !loop.getText().startsWith(header)) return;
  if (target.getText() === 'route.path') return 'direct';
  if (target.getText() !== 'path') return;
  const block = ts.findAncestor(target, ts.isBlock);
  const declarations = block?.statements
    .filter((s) => ts.isVariableStatement(s) && s.end < target.pos)
    .map((s) => s.getText());
  const map = 'const map = route.map ? { ...route.map, id: randomUUID() } : undefined;';
  const path = 'const path = map ? `/maps/${map.id}` : route.path;';
  if (declarations?.includes(map) && declarations.includes(path)) return 'mapped';
}

// Match Playwright navigation and the smoke walk's route table. Test titles,
// screenshots, anchor assertions and comments can all mention unvisited URLs.
function pageVisits(file) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) throw Error(`invalid TypeScript in ${file}`);
  const visits = new Set();
  const rows = [];
  let walked;
  function visit(node) {
    const target = pageNavigation(node);
    if (target) {
      visits.add(literal(target));
      walked ||= walkForm(target);
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.name.text === 'routes' &&
      node.parent.parent.parent === source &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    ) {
      for (const entry of node.initializer.elements.filter(ts.isObjectLiteralExpression)) {
        const prop = entry.properties.find(
          (p) => ts.isPropertyAssignment(p) && p.name.text === 'path',
        );
        rows.push({
          path: literal(prop?.initializer),
          map: entry.properties.find((p) => p.name?.text === 'map'),
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (walked)
    for (const { path, map } of rows) {
      const valid = path === '/maps/[id]' ? map?.initializer?.getText() === 'EDITOR_MAP' : !map;
      if (walked === 'direct' || valid) visits.add(path);
    }
  return visits;
}

// Prefer the static sibling at each segment, as in /maps/new and /maps/[id].
function requestRoute(url, routes) {
  const parts = url.split('/');
  let matches = routes.filter(
    (route) =>
      route.length === parts.length &&
      route.every(
        (segment, i) => segment === parts[i] || (parts[i] && /^\{[^{}]+\}$/.test(segment)),
      ),
  );
  for (const [i, part] of parts.entries()) {
    const exact = matches.filter((route) => route[i] === part);
    if (exact.length) matches = exact;
  }
  return matches[0]?.join('/');
}

function requests(file, paths) {
  const routes = paths.map((path) => path.split('/'));
  const visits = new Set();
  let body = false;
  for (const line of read(file).split(/\r?\n/)) {
    if (line.trimStart().startsWith('```')) body = !body;
    if (body) continue;
    const request =
      /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+\{\{base_url\}\}(\/[^\s?#]*)/.exec(line);
    if (request) visits.add(requestRoute(request[1], routes));
  }
  return visits;
}

function coverage(paths, api) {
  const files = new Map();
  const pattern = api ? /^smoke\/[\w-]+\.hurl$/ : /^e2e\/[\w-]+\.spec\.ts$/;
  return (status, route) => {
    if (status === 'pending') return;
    const file = typeof status === 'string' && /^covered by (\S+)$/.exec(status)?.[1];
    if (!pattern.test(file)) throw Error(`${route}: invalid coverage status or file`);
    try {
      if (!files.has(file)) files.set(file, api ? requests(file, paths) : pageVisits(file));
    } catch (error) {
      throw Error(`${route}: ${error.message}`);
    }
    if (!files.get(file).has(route)) return `${route}: no visit in ${file}`;
  };
}

function checkInventory(entries, paths, api, violations) {
  const key = api ? 'key_api_routes' : 'key_ui_paths';
  if (!Array.isArray(entries)) throw Error(`missing or invalid verification.${key}`);
  const covered = new Set();
  const verify = coverage(paths, api);
  for (const { path, status } of entries) {
    if (typeof path !== 'string') throw Error(`invalid path in ${key}`);
    const routes = paths.filter((p) =>
      api && path.endsWith('/*') ? p.startsWith(path.slice(0, -1)) : p === path,
    );
    if (!routes.length) violations.push(`${key}: no route for ${path}`);
    for (const route of routes) {
      if (covered.has(route)) violations.push(`${key}: duplicate entry for ${route}`);
      covered.add(route);
      const problem = verify(status, route);
      if (problem) violations.push(problem);
    }
  }
  for (const path of paths.filter((p) => !covered.has(p)))
    violations.push(`${path}: missing from verification.${key}`);
}

export function checkKeyRoutes(violations) {
  const { verification } = parse(read('constraints.yaml'));
  const routes = { api: [], pages: [] };
  if (!lstatSync('src').isDirectory() || !lstatSync('src/app').isDirectory())
    throw Error('expected src/app directory');
  discover('src/app', '', routes);
  checkInventory(verification?.key_api_routes, routes.api, true, violations);
  checkInventory(verification?.key_ui_paths, routes.pages, false, violations);
  return `${routes.api.length} API routes, ${routes.pages.length} pages`;
}
