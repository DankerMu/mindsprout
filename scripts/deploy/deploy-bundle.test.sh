# scripts/deploy/deploy-bundle.test.sh: pnpm deploy:bundle (design D3), run on the development machine
# (run_host) in the repository of build.test.sh at a made-up commit, with the docker stub.
BUNDLE=$REPO/scripts/deploy/bundle.sh OUT=deploy/out/mindsprout-0123456789ab.tar APP=mindsprout-app:0123456789ab

# bundle_repo: the repository of build.test.sh with deploy/bundle/ and a file under its lib/ that is no
# shell file, the stack files and the operator's document each with a made-up line, and a source file,
# all committed. Its git answers `rev-parse HEAD` with the made-up commit 0123456789ab...
bundle_repo() {
  local f
  repo && cp -R "$REPO/deploy/bundle" deploy/bundle && printf 'made-up\n' >deploy/bundle/lib/notes.txt &&
    mkdir -p docs/engineering src && printf 'made-up-source-4731\n' >src/app.ts || fail "no bundle repository"
  for f in deploy/compose.http.yaml deploy/Caddyfile docs/engineering/deployment-operator.md; do
    { cat "$REPO/$f" && printf '# made-up line\n'; } >"$f" || fail "no $f"
  done
  commit && answers none && stand_in git \
    "[ \"\$*\" != 'rev-parse HEAD' ] || { echo 0123456789abcdef0123456789abcdef01234567 && exit 0; }" 'exec "$real" "$@"'
}
# stand_in TOOL LINE...: $T/host/TOOL becomes a script of LINE..., in which $real is this machine's TOOL.
stand_in() {
  local real
  real=$(readlink "$T/host/$1") && rm "$T/host/$1" && printf '%s\n' '#!/bin/sh' "real='$real'" "${@:2}" >"$T/host/$1" &&
    chmod +x "$T/host/$1" || fail "no stand-in for $1"
}
# answers HOW: the docker stub's reply. `image inspect HOW` fails, printing on both streams; `save -o FILE`
# writes made-up bytes to FILE and then, when HOW is fail or term, fails or sends TERM to its caller.
answers() {
  printf '%s\n' '#!/bin/sh' "[ \"\$1 \$2 \$3\" != 'image inspect $1' ] || { echo '[]' && echo 'No such image' >&2 && exit 1; }" \
    "[ \"\$1\" = save ] || exit 0" "printf 'made-up images\n' >\"\$3\"" "case $1 in fail) exit 1 ;; term) kill -TERM \$PPID ;; esac" \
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
  same "$(cat "$T/u/images.tar")" "made-up images" "images.tar"
  same "$(cat "$T/u/MANIFEST")" "$(printf '%s\n' TAG=0123456789ab "APP_IMAGE=$APP" "DB_IMAGE=$db" "PROXY_IMAGE=$proxy" \
    "IMAGES_SHA256=$(sha "$T/u/images.tar")")" "MANIFEST"
  same "$(calls docker)|$(calls ssh)|$(calls curl)" "4|0|0" "docker, ssh and curl calls"
  same "$(cat "$CALLS"/docker.{1,2,3,4}.args | sed 12d)" "$(printf '%s\n' image inspect "$APP" image inspect "$db" \
    image inspect "$proxy" save -o "$APP" "$db" "$proxy")" "docker arguments"
  for e in made-up-source-4731 made-up-target-4732 made-up-value-4733 acceptance.example; do
    lacks "$T/u" "$e" && lacks "$T/out" "$e" && lacks "$T/err" "$e" && lacks "$CALLS" "$e"
  done
}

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
    run_host bash "$BUNDLE" && refused "pnpm deploy:build" && has "$T/err" "$ref"
    for f in "$CALLS"/docker.*.args; do same "$(head -n 2 "$f" | tr '\n' ' ')" "image inspect " "a docker call for $ref"; done
    [ ! -e deploy/out ] || fail "deploy/out written without $ref"
  done
}

test_bundle_refuses_a_modified_tracked_file_and_an_untracked_file() {
  bundle_repo && printf 'y\n' >>README
  run_host bash "$BUNDLE" && refused "working tree is not clean"
  run_host git checkout -q -- README && printf 'notes\n' >notes.txt
  run_host bash "$BUNDLE" && refused "working tree is not clean"
  same "$(calls docker)" 0 "docker calls"
  [ ! -e deploy/out ] || fail "deploy/out written from a dirty tree"
}

test_bundle_refuses_a_tag_whose_bundle_or_checksum_file_is_there_and_keeps_both() {
  bundle_repo && mkdir deploy/out
  local files f
  for files in ".tar .tar.sha256" .tar .tar.sha256; do
    rm -f deploy/out/* && for f in $files; do printf 'made-up %s\n' "$f" >"deploy/out/mindsprout-0123456789ab$f"; done
    run_host bash "$BUNDLE" && refused "deploy/out/mindsprout-0123456789ab${files%% *} exists"
    same "$(cd deploy/out && ls -A && cat ./*)" "$(for f in $files; do echo "mindsprout-0123456789ab$f"; done
      for f in $files; do echo "made-up $f"; done)" "deploy/out holding $files"
  done
  same "$(calls docker)" 0 "docker calls"
}

test_bundle_refuses_while_the_partial_directory_of_the_tag_is_there_and_keeps_it() {
  local p=deploy/out/.mindsprout-0123456789ab.partial
  bundle_repo && mkdir -p "$p" && printf 'made-up\n' >"$p/x"
  run_host bash "$BUNDLE" && refused "$p exists"
  same "$(ls -A deploy/out)|$(ls -A "$p")|$(cat "$p/x")" "${p#deploy/out/}|x|made-up" "deploy/out"
  ! grep -qx save "$CALLS"/docker.*.args || fail "docker save called"
}

test_bundle_that_fails_after_the_first_rename_or_whose_tar_lacks_an_entry_leaves_no_file_of_the_tag() {
  bundle_repo && stand_in mv "[ ! -e '$T/mv.once' ] || exit 1" ": >'$T/mv.once'" 'exec "$real" "$@"'
  run_host bash "$BUNDLE"
  same "$([ "$rc" -ne 0 ] && echo refused)|$(ls -A deploy/out)" "refused|" "a second rename that fails"
  ln -sf "$(command -v mv)" "$T/host/mv" && stand_in tar 'for a; do shift && [ "$a" = images.tar ] || set -- "$@" "$a"; done' 'exec "$real" "$@"'
  run_host bash "$BUNDLE" && refused "the bundle does not hold its entries"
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
