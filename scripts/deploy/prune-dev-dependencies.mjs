// scripts/deploy/prune-dev-dependencies.mjs APP: the runtime stage's step after the production
// install, which keeps a package package.json lists only under devDependencies when a production
// package names it as a peer (next's @playwright/test, the @types/* peers). Before removing
// anything, check the surviving packages' required peers and the allowed runtime version.
// Remove unused peer packages, their unreachable dependencies and stale links and shims.
// Re-read the store and exit 1 naming each development-only or unreachable package or dangling link.
// Plain Node, the one interpreter of the image, and with no dependency, since it prunes them.
import fs from 'node:fs';
import path from 'node:path';

const app = fs.realpathSync(process.argv[2]);
const store = path.join(app, 'node_modules/.pnpm');
const hoist = path.join(store, 'node_modules');
const manifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
const own = (m) => new Set(Object.keys({ ...m.dependencies, ...m.optionalDependencies }));
const root = { ...manifest(app), nm: path.join(app, 'node_modules') };
const devOnly = new Set(Object.keys(root.devDependencies ?? {}).filter((n) => !own(root).has(n)));
const isLink = (p) => fs.lstatSync(p).isSymbolicLink();

// Never collect cleanup candidates through a directory symlink.
function children(dir) {
  if (!fs.existsSync(dir)) return [];
  if (fs.realpathSync(dir) !== dir) throw new Error(`unexpected directory link: ${dir}`);
  return fs.readdirSync(dir);
}

// entries(dir): [name, path] of each package in a node_modules directory, scoped ones included.
function entries(dir) {
  const names = children(dir).filter((n) => !n.startsWith('.'));
  const scoped = (n) => children(path.join(dir, n)).map((m) => `${n}/${m}`);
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

// pnpm's nearest package links shadow the hoist and the app's links. Compare
// physical packages: a surviving copy of the same name may be a different peer.
function resolvedPackage(packages, dirs, name) {
  for (const dir of dirs) {
    const link = path.join(dir, name);
    if (fs.existsSync(link)) return packages.get(fs.realpathSync(link));
  }
}

function peerErrors(packages, dirs, from) {
  const errors = [];
  for (const name in from.peerDependencies) {
    if (name.startsWith('@types/') || from.peerDependenciesMeta?.[name]?.optional === true)
      continue;
    const peer = resolvedPackage(packages, dirs, name);
    if (peer ? !peer.linkers.length : devOnly.has(name))
      errors.push(
        `${name} ${peer ? peer.version : 'missing'} (required peer of ${from.name} ${from.version})`,
      );
  }
  return errors;
}

function requirements(packages) {
  const errors = [];
  for (const [dir, from] of [[app, root], ...packages]) {
    if (from !== root && !from.linkers.length) continue;
    const dirs =
      from === root ? [root.nm] : [path.join(dir, 'node_modules'), from.nm, hoist, root.nm];
    errors.push(...peerErrors(packages, dirs, from));
    if (from.name === 'next') errors.push(...nextRequirements(packages, dirs, from));
  }
  return errors;
}

function nextRequirements(packages, dirs, from) {
  if (!from.dependencies?.postcss) return [];
  const target = resolvedPackage(packages, dirs, 'postcss');
  return target?.name === 'postcss' &&
    target.linkers.length &&
    target.version === from.dependencies.postcss
    ? []
    : [`postcss ${from.dependencies.postcss} (not resolved for next ${from.version})`];
}

function forbidden(packages) {
  return [...packages.values()].flatMap(({ name, version, linkers }) => {
    if (!linkers.length || !devOnly.has(name)) return [];
    // Only next's own exact version of postcss qualifies, never the root's pin.
    if (
      name === 'postcss' &&
      version &&
      version !== root.devDependencies.postcss &&
      linkers.every((from) => from.name === 'next' && from.dependencies?.postcss === version)
    )
      return [];
    return [`${name} ${version} (development only)`];
  });
}

function staleShim(shim) {
  if (isLink(shim)) return !fs.existsSync(shim);
  // pnpm can emit two exec branches (local interpreter or PATH). Both
  // must identify the same file before we can decide whether to remove it.
  const lines = fs
    .readFileSync(shim, 'utf8')
    .split('\n')
    .filter((line) => /^\s*exec\s/.test(line));
  const form = /^\s*exec\s+(?:(?:node|bun|"\$basedir\/(?:node|bun)")\s+)?"\$basedir\/([^"]+)"/;
  const targets = new Set(lines.map((line) => form.exec(line)?.[1]));
  if (targets.size !== 1 || targets.has(undefined))
    throw new Error(`unrecognised shim: ${path.relative(app, shim)}`);
  return !fs.existsSync(path.join(path.dirname(shim), ...targets));
}

// leftovers(packages): the links, .bin shims and scope directories that point at nothing.
function leftovers(packages) {
  const dirs = [root.nm, hoist];
  for (const [dir, p] of packages) dirs.push(p.nm, path.join(dir, 'node_modules'));
  return dirs.flatMap((dir) => {
    const bin = path.join(dir, '.bin');
    const stale = children(bin)
      .map((n) => path.join(bin, n))
      .filter(staleShim);
    const scopes = children(dir).filter((n) => n.startsWith('@'));
    const empty = scopes
      .map((n) => path.join(dir, n))
      .filter((s) => !children(s).length && !isLink(s));
    const links = entries(dir).map(([, p]) => p);
    return [...stale, ...empty, ...links.filter((p) => isLink(p) && !fs.existsSync(p))];
  });
}

function check(errors) {
  for (const o of errors) console.error(`prune-dev-dependencies: still in the image: ${o}`);
  if (errors.length) process.exit(1);
}

const before = graph();
check([...requirements(before), ...forbidden(before)]);
// Reject unknown shims or unsafe cleanup directories before changing the store.
leftovers(before);
for (const p of [...before.values()].filter((q) => !q.linkers.length)) {
  console.log(`removed ${p.name} ${p.version}`);
  fs.rmSync(path.join(store, p.key), { recursive: true });
}
// Two passes: removing a scope's last dangling link empties its directory.
[0, 1].forEach(() => leftovers(graph()).forEach((p) => fs.rmSync(p, { recursive: true })));

const packages = graph();
const offenders = forbidden(packages);
for (const { name, version, linkers } of packages.values())
  if (!linkers.length) offenders.push(`${name} ${version} (unreachable)`);
offenders.push(...leftovers(packages).map((p) => `${path.relative(app, p)} (dangling)`));
check(offenders);
