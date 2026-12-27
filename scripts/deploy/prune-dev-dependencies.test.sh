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
  mkdir -p "$S/node_modules/.bin" && printf '{"name":"app","version":"1","dependencies":{"next":"1","prod":"1"},%s}\n' \
    '"devDependencies":{"@playwright/test":"1","@types/node":"1","postcss":"8.5.32","vitest":"1"}' >"$A/package.json"
  local optional=',"peerDependenciesMeta":{"@playwright/test":{"optional":true}}'
  [ "${1:-}" != required ] || optional=''
  pkg next ',"dependencies":{"postcss":"1","shared":"1"},"peerDependencies":{"@playwright/test":"1"}'"$optional"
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

# Snapshot package files and links before an expected refusal.
prune_tree() {
  (cd "$A" && { find . -print; find . -type l -exec readlink {} \;; find . -type f -exec cksum {} +; } | LC_ALL=C sort)
}

prune_refused() {
  local before part
  before=$(prune_tree) || fail "no store before prune"
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/out")" "1|" "prune refusal"
  for part; do has "$T/err" "$part"; done
  same "$(prune_tree)" "$before" 'nothing removed before refusal'
}

test_prune_refuses_to_remove_a_required_peer_before_changing_any_package_or_link() {
  app required
  prune_refused next @playwright/test
}

test_prune_checks_the_resolved_peer_including_the_hoist_and_root_fallbacks() {
  app && rm "$(from next)/@playwright/test"
  pkg prod ',"peerDependencies":{"@playwright/test":"1"},"peerDependenciesMeta":{"@playwright/test":{"optional":"true"}}'
  prune_refused '@playwright/test 1 (required peer of prod 1)'
  rm "$S/node_modules/@playwright/test" && link "$A/node_modules" @playwright/test
  prune_refused '@playwright/test 1 (required peer of prod 1)'
}

test_prune_protects_the_actual_required_peer_when_a_second_version_stays() {
  app
  local other="$S/other/node_modules/postcss"
  mkdir -p "$other" && echo '{"name":"postcss","version":"2"}' >"$other/package.json"
  ln -s "$other" "$S/node_modules/postcss"
  pkg prod ',"peerDependencies":{"postcss":"*"}'
  prune_refused prod 'postcss 2'
  link "$(from prod)" postcss
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/err")" '0|' 'nearer required peer survives'
  [ -d "$S/postcss" ] && [ ! -e "$S/other" ] || fail 'wrong peer removed'
}

test_prune_checks_the_root_manifest_for_required_peers_too() {
  app && link "$A/node_modules" @playwright/test
  sed 's/^{/{"peerDependencies":{"@playwright\/test":"1"},/' "$A/package.json" >"$T/root"
  mv "$T/root" "$A/package.json"
  prune_refused 'app 1' @playwright/test
}

test_prune_ignores_required_peers_of_a_removed_package() {
  app
  pkg @playwright/test ',"peerDependencies":{"vitest":"1"}'
  pkg vitest && link "$(from @playwright/test)" vitest
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/err")" '0|' 'only removed peer users'
  has "$T/out" 'removed vitest 1'
}

test_prune_rejects_the_development_pin_even_when_next_declares_it() {
  app
  pkg next ',"dependencies":{"postcss":"8.5.32","shared":"1"}'
  echo '{"name":"postcss","version":"8.5.32"}' >"$(from postcss)/postcss/package.json"
  prune_refused 'postcss 8.5.32 (development only)'
}

test_prune_rejects_a_version_other_than_the_one_declared_by_next() {
  app
  pkg next ',"dependencies":{"postcss":"2","shared":"1"}'
  prune_refused 'postcss 1 (development only)'
}

test_prune_rejects_a_postcss_link_missing_from_next_dependencies() {
  app
  pkg next ',"optionalDependencies":{"postcss":"1"}'
  prune_refused 'postcss 1 (development only)'
}

test_prune_rejects_a_missing_postcss_needed_by_next() {
  app && rm "$(from next)/postcss"
  prune_refused 'next' 'postcss'
}

test_prune_handles_direct_and_node_shims_at_every_level() {
  app
  local bin name
  for bin in "$A/node_modules/.bin" "$S/node_modules/.bin" "$(from prod)/.bin" "$(from prod)/prod/node_modules/.bin"; do
    mkdir -p "$bin" && echo ok >"$bin/../.kept-cli"
    for name in .kept-cli missing; do
      printf '#!/bin/sh\nexec "$basedir/../%s" "$@"\n' "$name" >"$bin/$name"
      printf '#!/bin/sh\nexec node "$basedir/../%s" "$@"\n' "$name" >"$bin/node-$name"
    done
  done
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/err")" '0|' 'recognised shims'
  for bin in "$A/node_modules/.bin" "$S/node_modules/.bin" "$(from prod)/.bin" "$(from prod)/prod/node_modules/.bin"; do
    [ -f "$bin/.kept-cli" ] && [ -f "$bin/node-.kept-cli" ] || fail "lost valid shims under $bin"
    [ ! -e "$bin/missing" ] && [ ! -e "$bin/node-missing" ] || fail "stale shims under $bin"
  done
}

test_prune_reports_an_unrecognised_shim_instead_of_leaving_it_silently() {
  app
  printf '#!/bin/sh\n# exec node "$basedir/../shared/cli.js"\nexec unknown nowhere\n' >"$S/node_modules/.bin/unknown"
  prune_refused '.bin/unknown' 'unrecognised'
}

test_prune_never_deletes_through_a_symlinked_bin_directory() {
  app && mkdir "$T/elsewhere" && ln -s "$T/elsewhere" "$A/node_modules/.bin"
  printf 'exec node "$basedir/missing"\n' >"$T/elsewhere/entry"
  prune_refused 'node_modules/.bin'
  [ -f "$T/elsewhere/entry" ] || fail 'removed external file'
}

# Simulate a missed package and link removal, testing the final independent scan.
test_prune_detects_an_unreachable_package_and_a_dangling_link_after_removal() {
  app
  cat >"$T/drop.mjs" <<'DROP'
import fs from 'node:fs';
const remove = fs.rmSync;
fs.rmSync = (target, options) => {
  if (!target.endsWith('/playwright') && !target.endsWith('/@types/node')) remove(target, options);
};
DROP
  run_host node --import "$T/drop.mjs" "$PRUNE" "$A"
  same "$rc" 1 'incomplete prune'
  has "$T/err" 'playwright 1 (unreachable)'
  has "$T/err" 'node_modules/.pnpm/node_modules/@types/node (dangling)'
}

test_prune_rejects_a_misnamed_dependency_linked_as_postcss() {
  app && pkg wrong && rm "$(from next)/postcss" && ln -s "$(from wrong)/wrong" "$(from next)/postcss"
  prune_refused 'next' 'postcss'
}

test_prune_preserves_link_shims_only_while_their_target_exists() {
  app
  local bin="$S/node_modules/.bin"
  ln -s ../shared/cli.js "$bin/valid" && ln -s ../shared/missing "$bin/invalid"
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/err")" '0|' 'link shims'
  [ -L "$bin/valid" ] && [ ! -L "$bin/invalid" ] || fail 'wrong link shims retained'
}

test_prune_rejects_an_ambiguous_launcher_without_removing_the_live_target() {
  app
  printf 'exec "$basedir/node" "$basedir/../shared/cli.js" "$@"\nexec node "$basedir/../missing" "$@"\n' >"$S/node_modules/.bin/ambiguous"
  prune_refused '.bin/ambiguous' 'unrecognised'
}

test_prune_refuses_if_a_required_development_peer_is_not_linked_anywhere() {
  app required
  rm "$(from next)/@playwright/test" "$S/node_modules/@playwright/test"
  prune_refused next @playwright/test
}

test_prune_requires_each_next_version_to_resolve_its_own_postcss_pin() {
  app
  local other="$S/next-two/node_modules/next"
  mkdir -p "$other" && echo '{"name":"next","version":"2","dependencies":{"postcss":"2"}}' >"$other/package.json"
  ln -s "$other" "$(from prod)/next" && link "$S/node_modules" postcss
  prune_refused next postcss
}

test_prune_keeps_the_production_version_of_a_hoisted_required_peer() {
  app && link "$S/node_modules" postcss
  pkg prod ',"peerDependencies":{"postcss":"1"}'
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/err")" '0|' 'reachable hoisted peer'
  [ "$S/node_modules/postcss" -ef "$(from postcss)/postcss" ] || fail 'lost the hoisted peer'
}

test_prune_keeps_matching_interpreter_branches_of_a_live_launcher() {
  app
  local bin="$S/node_modules/.bin" interpreter
  for interpreter in node bun; do
    printf '  exec "$basedir/%s"  "$basedir/../shared/cli.js" "$@"\n  exec %s  "$basedir/../shared/cli.js" "$@"\n' \
      "$interpreter" "$interpreter" >"$bin/$interpreter"
  done
  run_host node "$PRUNE" "$A"
  same "$rc|$(cat "$T/err")" '0|' 'two matching branches'
  [ -f "$bin/node" ] && [ -f "$bin/bun" ] || fail 'removed valid launcher'
}
