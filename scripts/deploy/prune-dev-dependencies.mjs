// scripts/deploy/prune-dev-dependencies.mjs APP: the runtime stage's step after the production
// install, which keeps a package package.json lists only under devDependencies when a production
// package names it as a peer (next's @playwright/test, the @types/* peers). It removes from
// APP/node_modules/.pnpm each such package no remaining package lists as its own dependency, then
// each package no longer reachable from APP/node_modules (playwright, undici-types... today), then
// the links, .bin shims and scope directories left pointing at nothing; it then re-reads the store
// and exits 1 naming each development-only or unreachable package or dangling link that remains.
// Plain Node, the one interpreter of the image, and with no dependency, since it prunes them.
import fs from 'node:fs';
import path from 'node:path';

// A development-only name stays only while each remaining package that lists it under its own
// dependencies is named here: next depends on its own postcss, another version than the root's pin.
const ALLOWED = { postcss: ['next'] };

const app = fs.realpathSync(process.argv[2]);
const store = path.join(app, 'node_modules/.pnpm');
const manifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
const own = (m) => new Set(Object.keys({ ...m.dependencies, ...m.optionalDependencies }));
const root = { ...manifest(app), nm: path.join(app, 'node_modules') };
const devOnly = new Set(Object.keys(root.devDependencies ?? {}).filter((n) => !own(root).has(n)));
const isLink = (p) => fs.lstatSync(p).isSymbolicLink();

// entries(dir): [name, path] of each package in a node_modules directory, scoped ones included.
function entries(dir) {
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => !n.startsWith('.')) : [];
  const scoped = (n) => fs.readdirSync(path.join(dir, n)).map((m) => `${n}/${m}`);
  return names
    .flatMap((n) => (n.startsWith('@') ? scoped(n) : [n]))
    .map((n) => [n, path.join(dir, n)]);
}

// storePackages(): each package of the store by its real path, with its store directory.
function storePackages() {
  const packages = new Map();
  for (const key of fs.readdirSync(store)) {
    const nm = path.join(store, key, 'node_modules');
    const found = fs.existsSync(nm) && entries(nm).find(([, p]) => !isLink(p));
    if (found) packages.set(found[1], { ...manifest(found[1]), key, nm, linkers: [] });
  }
  return packages;
}

// graph(): the store's packages, each reachable one with the packages that link to it; a link to a
// development-only name is followed only when its package lists that name as its own.
function graph() {
  const packages = storePackages();
  const queue = [root];
  for (const from of queue) {
    for (const [name, link] of entries(from.nm)) {
      const to = isLink(link) && fs.existsSync(link) && packages.get(fs.realpathSync(link));
      if (!to || (devOnly.has(name) && !own(from).has(name))) continue;
      to.linkers.push(from);
      if (to.linkers.length === 1) queue.push(to);
    }
  }
  return packages;
}

// leftovers(packages): the links, .bin shims and scope directories that point at nothing.
function leftovers(packages) {
  const dirs = [root.nm, path.join(store, 'node_modules')];
  for (const [dir, p] of packages) dirs.push(p.nm, path.join(dir, 'node_modules'));
  return dirs.flatMap((dir) => {
    const bin = path.join(dir, '.bin');
    const shims = fs.existsSync(bin) ? fs.readdirSync(bin).map((n) => path.join(bin, n)) : [];
    const stale = shims.filter((s) => {
      const target = /exec node +"\$basedir\/([^"]+)"/.exec(fs.readFileSync(s, 'utf8'));
      return target && !fs.existsSync(path.join(bin, target[1]));
    });
    const scopes = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.startsWith('@')) : [];
    const empty = scopes.map((n) => path.join(dir, n)).filter((s) => !fs.readdirSync(s).length);
    const links = entries(dir).map(([, p]) => p);
    return [...stale, ...empty, ...links.filter((p) => isLink(p) && !fs.existsSync(p))];
  });
}

for (const p of [...graph().values()].filter((q) => !q.linkers.length)) {
  console.log(`removed ${p.name} ${p.version}`);
  fs.rmSync(path.join(store, p.key), { recursive: true });
}
// Two passes: removing a scope's last dangling link empties its directory.
[0, 1].forEach(() => leftovers(graph()).forEach((p) => fs.rmSync(p, { recursive: true })));

const packages = graph();
const offenders = [...packages.values()].flatMap(({ name, version, linkers }) => {
  const allowed = linkers.every((from) => ALLOWED[name]?.includes(from.name));
  if (!linkers.length) return [`${name} ${version} (unreachable)`];
  return devOnly.has(name) && !allowed ? [`${name} ${version} (development only)`] : [];
});
offenders.push(...leftovers(packages).map((p) => `${path.relative(app, p)} (dangling)`));
for (const o of offenders) console.error(`prune-dev-dependencies: still in the image: ${o}`);
process.exitCode = offenders.length ? 1 : 0;
