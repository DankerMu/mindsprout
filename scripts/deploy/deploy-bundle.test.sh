# scripts/deploy/deploy-bundle.test.sh: pnpm deploy:bundle (design D3), run on the development machine
# (run_host) in the repository of build.test.sh at a made-up commit, with the docker stub.
BUNDLE=$REPO/scripts/deploy/bundle.sh OUT=deploy/out/mindsprout-0123456789ab.tar APP=mindsprout-app:0123456789ab

# bundle_repo: the repository of build.test.sh with deploy/bundle/ and a file under its lib/ that is no
# shell file, the stack files and the operator's document each with a made-up line, and a source file,
# all committed. Its git answers `rev-parse HEAD` with the made-up commit 0123456789ab...
bundle_repo() {
  local f
  repo && cp -R "$REPO/deploy/bundle/." deploy/bundle && printf 'made-up\n' >deploy/bundle/lib/notes.txt &&
    mkdir -p docs/engineering src && printf 'made-up-source-4731\n' >src/app.ts || fail "no bundle repository"
  for f in deploy/compose.http.yaml deploy/Caddyfile docs/engineering/deployment-operator.md; do
    { cat "$REPO/$f" && printf '# made-up line\n'; } >"$f" || fail "no $f"
  done
  commit && saved_images clean || fail 'creating docker save fixture'
  # Resolve the made-up id to this exact commit for real Git object reads, even if HEAD moves.
  run_host git update-ref refs/replace/0123456789abcdef0123456789abcdef01234567 HEAD
  same "$rc" 0 'registering the fixture commit'
  ln -s "$(command -v rmdir)" "$T/host/rmdir" || fail 'no rmdir'
  answers none && stand_in git \
    "[ \"\$*\" != 'rev-parse HEAD' ] || { echo 0123456789abcdef0123456789abcdef01234567 && exit 0; }" 'exec "$real" "$@"'
}
# stand_in TOOL LINE...: $T/host/TOOL becomes a script of LINE..., in which $real is this machine's TOOL.
stand_in() {
  local real
  real=$(readlink "$T/host/$1") && rm "$T/host/$1" && printf '%s\n' '#!/bin/sh' "real='$real'" "${@:2}" >"$T/host/$1" &&
    chmod +x "$T/host/$1" || fail "no stand-in for $1"
}
# A docker save archive. Put the app second and a server map in a different image.
# Its two app layers exercise both Docker's plain tar and containerd's compressed blobs.
saved_images() (
  set -e
  mkdir -p "$T/saved/blobs/sha256" "$T/saved/base" "$T/tree/app/.next/"{server/chunks,build,static}
  cd "$T/tree"
  touch app/.next/server/chunks/page.js app/.next/static/client.js.map app/.next/build/cache.map.txt
  touch app/.next/server/chunks/private.js.map
  tar -cf "$T/saved/other.tar" app/.next/server/chunks/private.js.map
  if [ "$1" != hidden ]; then rm app/.next/server/chunks/private.js.map; fi
  tar -cf "$T/saved/base/layer.tar" ./app
  if [ "$1" = hidden ]; then mv app/.next/server/chunks/{private.js.map,.wh..wh..opq}; fi
  if [ "$1" = build ] || [ "$1" = zstd-map ]; then touch app/.next/build/private.map; fi
  tar -czf "$T/saved/blobs/sha256/$PG_DIGEST" app/.next/build app/.next/server
  cd "$T/saved"
  local layers='["base/layer.tar","blobs/sha256/'"$PG_DIGEST"'"]' ref=$APP extra=''
  case "$1" in
    wrong-tag) ref=mindsprout-app:aaaaaaaaaaaa ;;
    ambiguous) extra=',{"RepoTags":["'"$APP"'"],"Layers":["base/layer.tar"]}' ;;
    missing) rm base/layer.tar ;;
    malformed) echo 'invalid layer' >base/layer.tar ;;
    empty) : >"blobs/sha256/$PG_DIGEST" ;;
    zstd | zstd-map)
      node -e 'const z=require("node:zlib"), f=require("node:fs"), p=process.argv[1];
        f.writeFileSync(p, z.zstdCompressSync(z.gunzipSync(f.readFileSync(p))))' "blobs/sha256/$PG_DIGEST" || exit 1 ;;
    no-layers) layers='[]' ;;
    unsafe) layers='["../other.tar"]' ;;
  esac
  printf '[{"RepoTags":["other"],"Layers":["other.tar"]},{"RepoTags":["another","%s"],"Layers":%s}%s]\n' \
    "$ref" "$layers" "$extra" >manifest.json
  if [ "$1" = invalid ]; then echo 'invalid manifest' >manifest.json; fi
  local entries=(manifest.json other.tar base blobs)
  if [ "$1" = repeated ]; then entries+=(base/layer.tar); fi
  tar -cf "$T/saved.tar" "${entries[@]}"
)
# The docker stub can simulate a change at the last inspect, then writes the fixture on save.
answers() {
  printf '%s\n' '#!/bin/sh' "[ \"\$1 \$2 \$3\" != 'image inspect $1' ] || { echo '[]' && echo 'No such image' >&2 && exit 1; }" \
    "if [ \"\$*\" = 'image inspect mindsprout-caddy:sha256-$CADDY_DIGEST' ]; then ${2:-:}; exit \$?; fi" \
    "[ \"\$1\" = save ] || exit 0" 'cat "$HOME/../saved.tar" >"$3" || exit 1' "case $1 in fail) exit 1 ;; term) kill -TERM \$PPID ;; esac" \
    >"$CALLS/docker.reply" && chmod +x "$CALLS/docker.reply"
}
# sha FILE: the SHA-256 of FILE, computed by node, not by the tool the command uses.
sha() { node -p 'require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex")' "$1"; }
# headers FILE: per header of the tar FILE, name|type|magic and version in hex|uid|gid|uname|gname.
headers() {
  node -e 'const b = require("fs").readFileSync(process.argv[1]); const f = (o, n) => b.toString("latin1", o, o + n).replace(/\0.*$/s, "");
    for (let o = 0; b[o]; o += 512 + Math.ceil(parseInt(f(o + 124, 12), 8) / 512) * 512) console.log([f(o, 100), f(o + 156, 1),
      b.toString("hex", o + 257, o + 265), parseInt(f(o + 108, 8), 8), parseInt(f(o + 116, 8), 8), f(o + 265, 32), f(o + 297, 32)].join("|"))' "$1"
}
# unpacked: the bundle unpacked into $T/u, a directory in no git repository.
unpacked() {
  mkdir "$T/u" && tar -xf "$OUT" -C "$T/u" || fail "cannot unpack $OUT"
  ! git -C "$T/u" rev-parse --git-dir >/dev/null 2>&1 || fail "$T/u is in a git repository"
}

bundle_refused() {
  refused "$1"
  grep -q '^deploy:bundle: ' "$T/err" || fail 'missing deploy:bundle: prefix'
}

test_bundle_omits_an_ignored_shell_file() {
  bundle_repo && echo /deploy/bundle/lib/ignored.sh >>.git/info/exclude &&
    echo 'ignored-script' >deploy/bundle/lib/ignored.sh || fail 'ignored file'
  run_host bash "$BUNDLE"
  same "$rc" 0 'bundle with ignored file'
  unpacked && [ ! -e "$T/u/lib/ignored.sh" ] || fail 'bundle holds ignored.sh'
}

test_bundle_uses_the_original_commit_when_head_moves_during_inspection() {
  bundle_repo && cp deploy/Caddyfile "$T/original" && answers none 'git checkout -q HEAD^' || fail 'moving HEAD fixture'
  run_host bash "$BUNDLE"
  [ ! -e deploy/Caddyfile ] || fail 'HEAD did not move'
  same "$rc" 0 'bundle after HEAD moved'
  unpacked && cmp "$T/original" "$T/u/Caddyfile" || fail 'lost the original stack file'
}

test_bundle_refuses_missing_committed_entries_without_falling_back_to_local_files() {
  bundle_repo && run_host git update-ref refs/replace/0123456789abcdef0123456789abcdef01234567 HEAD^
  same "$rc" 0 'commit without the bundle command'
  run_host bash "$BUNDLE" && bundle_refused 'cannot stage the committed bundle files'
  same "$(ls -A deploy/out)|$(calls docker)" '|3' 'no files or docker save'
}

test_bundle_copies_only_committed_bytes_despite_hidden_edits() {
  local paths=(deploy/Caddyfile deploy/compose.http.yaml deploy/bundle/deploy deploy/bundle/lib/images.sh docs/engineering/deployment-operator.md)
  local entries=(Caddyfile compose.http.yaml deploy lib/images.sh DEPLOY.md) i
  bundle_repo && run_host git update-index --skip-worktree "${paths[@]}"
  same "$rc" 0 'hiding the local edits'
  for i in "${!paths[@]}"; do
    cp "${paths[i]}" "$T/original-$i" && echo 'working copy' >>"${paths[i]}" || fail 'hidden edit'
  done
  run_host bash "$BUNDLE"
  same "$rc" 0 'bundle with hidden edits'
  unpacked
  for i in "${!paths[@]}"; do
    cmp "$T/original-$i" "$T/u/${entries[i]}" || fail "uncommitted ${entries[i]}"
  done
}

test_bundle_uses_the_committed_pins_even_if_the_working_pins_are_hidden() {
  local db=mindsprout-postgres:sha256-$PG_DIGEST proxy=mindsprout-caddy:sha256-$CADDY_DIGEST
  bundle_repo && hide_image_edits
  run_host bash scripts/deploy/bundle.sh
  [ ! -e reader-ran ] || fail 'sourced the hidden reader'
  same "$rc" 0 'bundle with hidden pins'
  unpacked
  cmp "$T/reader" "$T/u/lib/images.sh" || fail 'uncommitted image reader'
  same "$(tail -n 3 "$CALLS/docker.4.args")" "$(printf '%s\n' "$APP" "$db" "$proxy")" 'docker save references'
  same "$(sed -n '3,4p' "$T/u/MANIFEST")" "$(printf '%s\n' "DB_IMAGE=$db" "PROXY_IMAGE=$proxy")" 'manifest pins'
  cmp "$T/original" "$T/u/compose.yaml" || fail 'uncommitted compose.yaml'
}

test_bundle_holds_the_eight_entries_and_nothing_of_the_target_env_git_or_source() {
  bundle_repo && target DEPLOY_SSH=ops@acceptance.example DEPLOY_DIR=/made-up-target-4732 &&
    printf 'OPENAI_API_KEY=made-up-value-4733\n' >.env
  umask 077 # the bundle's modes are its own, not the umask's
  run_host bash "$BUNDLE"
  same "$rc|$(cat "$T/out" "$T/err")" "0|" "deploy:bundle"
  same "$(ls -A deploy/out)" "$(printf '%s\n' "${OUT##*/}" "${OUT##*/}.sha256")" "deploy/out"
  same "$(cat "$OUT.sha256")" "$(sha "$OUT")  ${OUT##*/}" "the checksum file"
  local e expected db=mindsprout-postgres:sha256-$PG_DIGEST proxy=mindsprout-caddy:sha256-$CADDY_DIGEST
  # Mode, owner 0:0 (GNU tar lists 0/0, bsdtar 0 0) and name of each entry, in the bundle's order.
  expected=$(printf '%s 1 %s\n' -rwxr-xr-x deploy drwxr-xr-x lib/
    for e in $(cd deploy/bundle/lib && printf 'lib/%s\n' *.sh) images.tar compose.yaml compose.http.yaml Caddyfile MANIFEST DEPLOY.md; do
      printf -- '-rw-r--r-- 1 %s\n' "$e"
    done)
  same "$(tar -tvf "$OUT" | awk '{ print $1, ($2 == "0/0" || $3 $4 == "00"), $NF }')" "$expected" "the listing"
  # The raw headers show what a listing hides (pax headers, AppleDouble ._ entries): only files and lib/, all
  # ustar 00 (7573746172003030), owner 0:0 and no owner names.
  same "$(headers "$OUT")" "$(awk '{ print $3 "|" ($3 == "lib/" ? 5 : 0) "|7573746172003030|0|0||" }' <<<"$expected")" "the headers"
  unpacked
  for e in compose.yaml compose.http.yaml Caddyfile; do cmp "deploy/$e" "$T/u/$e" || fail "$e is not deploy/$e"; done
  cmp docs/engineering/deployment-operator.md "$T/u/DEPLOY.md" || fail "DEPLOY.md is not the operator's document"
  cmp "$T/saved.tar" "$T/u/images.tar" || fail "images.tar differs from docker save"
  same "$(cat "$T/u/MANIFEST")" "$(printf '%s\n' TAG=0123456789ab "APP_IMAGE=$APP" "DB_IMAGE=$db" "PROXY_IMAGE=$proxy" \
    "IMAGES_SHA256=$(sha "$T/u/images.tar")")" "MANIFEST"
  same "$(calls docker)|$(calls ssh)|$(calls curl)" "4|0|0" "docker, ssh and curl calls"
  same "$(cat "$CALLS"/docker.{1,2,3,4}.args | sed 12d)" "$(printf '%s\n' image inspect "$APP" image inspect "$db" \
    image inspect "$proxy" save -o "$APP" "$db" "$proxy")" "docker arguments"
  for e in made-up-source-4731 made-up-target-4732 made-up-value-4733 acceptance.example; do
    lacks "$T/u" "$e" && lacks "$T/out" "$e" && lacks "$T/err" "$e" && lacks "$CALLS" "$e"
  done
}

map_check_refused() {
  refused 'source map check'
  same "$(cat "$T/err")" 'deploy:bundle: source map check failed' "$1: one safe diagnostic"
  same "$(ls -A deploy/out)" '' "$1: no partial or final bundle"
}

bundle_map_refusal() {
  bundle_repo && saved_images "$1" || fail "invalid test archive"
  run_host bash "$BUNDLE"
  map_check_refused "$1"
}

# bsdtar ignores TAR_OPTIONS. Apply the single synthetic GNU tar option explicitly
# on both hosts, only when it reaches tar from the bundle command.
tar_with_defaults() {
  stand_in tar 'if [ -n "${TAR_OPTIONS:-}" ]; then set -- "$TAR_OPTIONS" "$@"; unset TAR_OPTIONS; fi' 'exec "$real" "$@"'
}

test_bundle_refuses_a_map_even_when_tar_options_would_hide_it() {
  bundle_repo && saved_images hidden && tar_with_defaults || fail 'hidden map fixture'
  run_host 'TAR_OPTIONS=--exclude=*.map' bash "$BUNDLE"
  map_check_refused 'inherited exclusion'
}

test_bundle_ignores_tar_options_during_publication() {
  bundle_repo && tar_with_defaults || fail 'clean archive fixture'
  run_host 'TAR_OPTIONS=--exclude=images.tar' bash "$BUNDLE"
  same "$rc" 0 'clean bundle despite inherited exclusion'
  unpacked && cmp "$T/saved.tar" "$T/u/images.tar" || fail 'missing saved images'
}

test_bundle_refuses_a_server_map_hidden_by_a_later_layer() { bundle_map_refusal hidden; }
test_bundle_refuses_a_map_in_a_compressed_build_layer() { bundle_map_refusal build; }
test_bundle_checks_zstd_layers_and_keeps_only_clean_ones() {
  bundle_map_refusal zstd-map
  rm "$T/tree/app/.next/build/private.map" && saved_images zstd || fail 'clean zstd fixture'
  run_host bash "$BUNDLE"
  same "$rc" 0 'clean zstd layer'
  unpacked && cmp "$T/saved.tar" "$T/u/images.tar" || fail 'zstd archive changed'
}
test_bundle_refuses_a_missing_app_tag() { bundle_map_refusal wrong-tag; }
test_bundle_refuses_an_ambiguous_app_tag() { bundle_map_refusal ambiguous; }
test_bundle_refuses_an_ambiguous_layer_member() { bundle_map_refusal repeated; }
test_bundle_refuses_an_unreadable_image_manifest() { bundle_map_refusal invalid; }
test_bundle_refuses_an_app_with_no_layers() { bundle_map_refusal no-layers; }
test_bundle_refuses_an_unsafe_layer_reference() { bundle_map_refusal unsafe; }
test_bundle_refuses_a_missing_layer() { bundle_map_refusal missing; }
test_bundle_refuses_a_malformed_layer() { bundle_map_refusal malformed; }
test_bundle_refuses_an_empty_blob() { bundle_map_refusal empty; }

test_bundle_needs_no_target_runs_unpacked_outside_a_repository_and_stays_ignored() {
  bundle_repo && run_host bash "$BUNDLE"
  same "$rc|$(calls ssh)" "0|0" "exit and ssh calls without a target ($(cat "$T/err"))"
  unpacked && [ -x "$T/u/deploy" ] || fail "deploy is not executable"
  cd "$T/u" && run ./deploy nosuch && refused "unknown subcommand: nosuch" && cd "$T/repo" || fail "no repository"
  run_host git check-ignore -q "$OUT" && same "$rc" 0 "git check-ignore $OUT"
  run_host git status --porcelain && same "$rc|$(cat "$T/out")" "0|" "git status"
  run_host git ls-files deploy/out && same "$rc|$(cat "$T/out")" "0|" "git ls-files deploy/out"
}

test_bundle_refuses_each_image_missing_from_the_daemon_and_saves_nothing() {
  bundle_repo
  local ref f
  for ref in "$APP" "mindsprout-postgres:sha256-$PG_DIGEST" "mindsprout-caddy:sha256-$CADDY_DIGEST"; do
    rm -f "$CALLS"/docker.[0-9]* && answers "$ref"
    run_host bash "$BUNDLE" && bundle_refused "pnpm deploy:build" && has "$T/err" "$ref"
    for f in "$CALLS"/docker.*.args; do same "$(head -n 2 "$f" | tr '\n' ' ')" "image inspect " "a docker call for $ref"; done
    [ ! -e deploy/out ] || fail "deploy/out written without $ref"
  done
}

test_bundle_refuses_a_modified_tracked_file_and_an_untracked_file() {
  bundle_repo && printf 'y\n' >>README
  run_host bash "$BUNDLE" && bundle_refused "working tree is not clean"
  run_host git checkout -q -- README && printf 'notes\n' >notes.txt
  run_host bash "$BUNDLE" && bundle_refused "working tree is not clean"
  same "$(calls docker)" 0 "docker calls"
  [ ! -e deploy/out ] || fail "deploy/out written from a dirty tree"
}

test_bundle_refuses_a_tag_whose_bundle_or_checksum_file_is_there_and_keeps_both() {
  bundle_repo && mkdir deploy/out
  local files f
  for files in ".tar .tar.sha256" .tar .tar.sha256; do
    rm -f deploy/out/* && for f in $files; do printf 'made-up %s\n' "$f" >"deploy/out/mindsprout-0123456789ab$f"; done
    run_host bash "$BUNDLE" && bundle_refused "deploy/out/mindsprout-0123456789ab${files%% *} exists"
    same "$(cd deploy/out && ls -A && cat ./*)" "$(for f in $files; do echo "mindsprout-0123456789ab$f"; done
      for f in $files; do echo "made-up $f"; done)" "deploy/out holding $files"
  done
  same "$(calls docker)" 0 "docker calls"
}

test_bundle_refuses_while_the_partial_directory_of_the_tag_is_there_and_keeps_it() {
  local p=deploy/out/.mindsprout-0123456789ab.partial
  bundle_repo && mkdir -p "$p" && printf 'made-up\n' >"$p/x"
  run_host bash "$BUNDLE" && bundle_refused "$p exists"
  same "$(ls -A deploy/out)|$(ls -A "$p")|$(cat "$p/x")" "${p#deploy/out/}|x|made-up" "deploy/out"
  ! grep -qx save "$CALLS"/docker.*.args || fail "docker save called"
}

# A competitor acts at the last inspect, after the early checks but before mkdir.
race_at_last_inspect() {
  local p=deploy/out/.mindsprout-0123456789ab.partial action
  bundle_repo && mkdir deploy/out && echo 'winning archive' >"$T/archive" && echo 'winning checksum' >"$T/sum" ||
    fail 'race fixture'
  case $1 in
    lock) action="mkdir '$p' && cp '$T/archive' '$p/owner'" ;;
    pair) action="cp '$T/archive' '$OUT' && cp '$T/sum' '$OUT.sha256'" ;;
    checksum) action="cp '$T/sum' '$OUT.sha256'" ;;
  esac
  answers none "$action" || fail 'race reply'
  run_host bash "$BUNDLE"
  same "$(calls docker)" 3 'three inspections without a save'
  same "$(cat "$CALLS/docker.3.args")" "$(printf '%s\n' image inspect "mindsprout-caddy:sha256-$CADDY_DIGEST")" 'last inspect'
}

test_bundle_losing_the_lock_race_preserves_the_winners_directory() {
  local p=deploy/out/.mindsprout-0123456789ab.partial
  race_at_last_inspect lock
  bundle_refused "$p"
  same "$(ls -A deploy/out)|$(ls -A "$p")" "${p##*/}|owner" 'winner owns the only directory'
  cmp "$T/archive" "$p/owner" || fail 'changed the winning file'
}

test_bundle_keeps_the_pair_finished_before_lock_acquisition() {
  race_at_last_inspect pair
  bundle_refused "$OUT exists"
  same "$(ls -A deploy/out)" "$(printf '%s\n' "${OUT##*/}" "${OUT##*/}.sha256")" 'no partial directory'
  cmp "$T/archive" "$OUT" && cmp "$T/sum" "$OUT.sha256" || fail 'changed the winning pair'
}

test_bundle_rechecks_the_checksum_even_without_the_archive() {
  race_at_last_inspect checksum
  bundle_refused "$OUT.sha256 exists"
  same "$(ls -A deploy/out)" "${OUT##*/}.sha256" 'checksum only'
  cmp "$T/sum" "$OUT.sha256" || fail 'changed the winning checksum'
}

test_bundle_refuses_wrong_names_even_when_the_listing_length_matches() {
  bundle_repo && stand_in tar 'if [ "$*" = "-tf ../bundle.tar" ]; then' \
    '  "$real" "$@" | sed "s/^Caddyfile$/wrongname/"' 'else exec "$real" "$@"; fi'
  run_host bash "$BUNDLE" && bundle_refused 'the bundle does not hold its entries'
  same "$(ls -A deploy/out)" '' 'deploy/out after a wrong listing'
}

test_bundle_refuses_a_failed_listing_even_after_tar_printed_every_entry() {
  local entries
  bundle_repo && mkdir deploy/out || fail 'no empty output directory'
  stand_in tar 'if [ "$*" = "-tf ../bundle.tar" ]; then' \
    '  "$real" "$@" && : >"$HOME/listed"; exit 1' 'else exec "$real" "$@"; fi'
  stand_in shasum '[ ! -e "$HOME/listed" ] || : >"$HOME/checksummed"' 'exec "$real" "$@"'
  run_host bash "$BUNDLE"
  [ -e "$T/home/listed" ] || fail 'the real listing did not complete'
  same "$rc" 1 'tar failed after a complete listing'
  [ ! -s "$T/out" ] && printf '%s\n' 'deploy:bundle: the bundle does not hold its entries' | cmp -s - "$T/err" ||
    fail 'wrong output after a failed listing'
  [ ! -e "$T/home/checksummed" ] || fail 'checksummed a bundle after a failed listing'
  entries=$(ls -A deploy/out) || fail 'cannot inspect deploy/out'
  same "$entries" '' 'deploy/out after a failed listing'
}

test_bundle_that_fails_after_the_first_rename_or_whose_tar_lacks_an_entry_leaves_no_file_of_the_tag() {
  bundle_repo && stand_in mv "[ ! -e '$T/mv.once' ] || exit 1" ": >'$T/mv.once'" 'exec "$real" "$@"'
  run_host bash "$BUNDLE"
  same "$([ "$rc" -ne 0 ] && echo refused)|$(ls -A deploy/out)" "refused|" "a second rename that fails"
  ln -sf "$(command -v mv)" "$T/host/mv" && stand_in tar 'for a; do shift && [ "$a" = images.tar ] || set -- "$@" "$a"; done' 'exec "$real" "$@"'
  run_host bash "$BUNDLE" && bundle_refused "the bundle does not hold its entries"
  same "$(ls -A deploy/out)" "" "deploy/out after a tar without images.tar"
}

test_bundle_that_fails_while_it_writes_leaves_no_file_of_the_tag() {
  bundle_repo
  local how
  for how in fail term; do
    answers "$how" && run_host bash "$BUNDLE"
    [ "$rc" -ne 0 ] || fail "a save that ends in $how: exit 0"
    same "$(ls -A deploy/out)" "" "deploy/out after a save that ends in $how"
  done
  same "$(calls docker)|$(sed -n 1p "$CALLS/docker.8.args")" "8|save" "docker calls"
}
