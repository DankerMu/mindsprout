# scripts/deploy/prune-dev-dependencies.test.sh: the runtime stage's prune of development dependencies
# (design D2), run on the development machine (run_host) against a made-up app whose store is laid out
# as pnpm lays it out: .pnpm/<key>/node_modules/<name> and links between such directories.
PRUNE=$REPO/scripts/deploy/prune-dev-dependencies.mjs

# key NAME: the made-up store directory of NAME; next's names its peer, as pnpm's keys do.
key() { [ "$1" = next ] && echo next_peer+playwright+test || echo "${1#@}" | tr / +; }
# from NAME: the node_modules directory holding the package NAME and its dependencies' links.
from() { echo "$S/$(key "$1")/node_modules"; }
# pkg NAME [FIELDS]: the package NAME, version 1, in its store directory, FIELDS added to its manifest.
pkg() { mkdir -p "$(from "$1")/$1" && printf '{"name":"%s","version":"1"%s}\n' "$1" "${2:-}" >"$(from "$1")/$1/package.json"; }
# link DIR NAME...: DIR/NAME links to the package NAME in its store directory, for each NAME.
link() {
  local dir=$1 name && shift
  for name; do mkdir -p "$(dirname "$dir/$name")" && ln -s "$(from "$name")/$name" "$dir/$name"; done
}

# app: $A, whose next has postcss of its own and @playwright/test as a peer, and whose prod has
# @types/node as a peer; the hoisted links and a .bin shim of each kind are pnpm's.
app() {
  A=$T/app S=$T/app/node_modules/.pnpm
  mkdir -p "$S/node_modules/.bin" && printf '{"name":"app","dependencies":{"next":"1","prod":"1"},%s}\n' \
    '"devDependencies":{"@playwright/test":"1","@types/node":"1","postcss":"8.5.32","vitest":"1"}' >"$A/package.json"
  pkg next ',"dependencies":{"postcss":"1","shared":"1"},"peerDependencies":{"@playwright/test":"1"}'
  pkg prod ',"peerDependencies":{"@types/node":"1"}'
  pkg @playwright/test ',"dependencies":{"playwright":"1"}'
  pkg playwright ',"dependencies":{"shared":"1"}'
  pkg @types/node ',"dependencies":{"undici-types":"1"}'
  pkg postcss && pkg shared && pkg undici-types
  link "$A/node_modules" next prod && link "$(from next)" postcss shared @playwright/test
  link "$(from prod)" @types/node && link "$(from @playwright/test)" playwright
  link "$(from playwright)" shared && link "$(from @types/node)" undici-types
  link "$S/node_modules" playwright @playwright/test @types/node shared
  for p in playwright shared; do printf '#!/bin/sh\nexec node  "$basedir/../%s/cli.js" "$@"\n' $p >"$S/node_modules/.bin/$p"; done
  printf 'x\n' >"$(from shared)/shared/cli.js"
}

test_prune_removes_dev_only_packages_and_theirs_with_their_links_and_keeps_production_and_postcss() {
  app && run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/err")" "0|" "prune exit"
  same "$(LC_ALL=C sort "$T/out" | tr '\n' ' ')" \
    "removed @playwright/test 1 removed @types/node 1 removed playwright 1 removed undici-types 1 " "removed"
  same "$(ls "$S" | tr '\n' ' ')" "next_peer+playwright+test node_modules postcss prod shared " "store"
  same "$(cd "$A" && find -L . -type l)" "" "dangling links"
  same "$(ls -A "$S/node_modules" | tr '\n' ' ')|$(ls "$S/node_modules/.bin")" ".bin shared |shared" "hoisted"
  same "$(ls -A "$(from next)" | tr '\n' ' ')|$(ls -A "$(from prod)")" "next postcss shared |prod" "next and prod"
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/out" "$T/err")" "0|" "a second prune"
}

test_prune_fails_naming_a_dev_only_name_a_production_package_depends_on_unless_allowed() {
  app && pkg vitest && link "$(from prod)" vitest postcss
  printf '{"name":"prod","version":"1","dependencies":{"vitest":"1","postcss":"1"}}\n' >"$(from prod)/prod/package.json"
  run_host node "$PRUNE" "$A"
  [ "$rc" -ne 0 ] || fail "prune: exit 0 with vitest and postcss depended on by prod"
  same "$(sort "$T/err")" "$(printf 'prune-dev-dependencies: still in the image: %s\n' \
    'postcss 1 (development only)' 'vitest 1 (development only)')" "offenders"
  [ -d "$S/vitest" ] || fail "vitest, a dependency of prod, removed"
}
