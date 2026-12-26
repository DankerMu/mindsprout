# scripts/deploy/load.test.sh: the bundle command load (design D3, D7) and pnpm deploy:load, run staged in
# $TARGET/bundle/ under each shell, with the docker stub answering as the daemon does.
STACK=(compose.yaml compose.http.yaml Caddyfile) SHELLS=(sh) LOAD_ENV=(OPENAI_API_KEY=made-up-shell-4741
  MADE_UP=made-up-shell-4742 DOCKER_HOST=unix:///made-up/docker.sock)
[ ! -x /bin/dash ] || SHELLS+=(/bin/dash)
APP_B=mindsprout-app:bbbbbbbbbbbb DB_B=mindsprout-postgres:sha256-$PG_DIGEST PROXY_B=mindsprout-caddy:sha256-$CADDY_DIGEST
SUM_B=$(printf 'made-up images of tag B\n' >"$ROOT/images-b" && sha "$ROOT/images-b")

# fresh A|none: a new deployment directory with a secrets.env, a backups/ and, with A, made-up stack files
# of tag A. Its bundle/ holds made-up images.tar and stack files of tag B and the MANIFEST bundle.sh writes,
# whose IMAGES_SHA256 node computed. The harness's sha256sum, cp and mv; docker answers as the daemon.
fresh() {
  local f
  rm -rf "$TARGET" "$CALLS"/docker.* "$T"/*.once "$T/outside" && mkdir -p "$TARGET/backups" && cp -R "$REPO/deploy/bundle" "$TARGET/bundle" &&
    printf 'made-up dump\n' >"$TARGET/backups/made-up.dump" && printf "OPENAI_API_KEY='made-up-value-4743'\n" >"$TARGET/secrets.env" &&
    cp "$ROOT/images-b" "$TARGET/bundle/images.tar" && printf '%s\n' TAG=bbbbbbbbbbbb "APP_IMAGE=$APP_B" "DB_IMAGE=$DB_B" \
    "PROXY_IMAGE=$PROXY_B" "IMAGES_SHA256=$SUM_B" >"$TARGET/bundle/MANIFEST" || fail "no fixture"
  for f in "${STACK[@]}"; do
    printf 'made-up %s of tag B\n' "$f" >"$TARGET/bundle/$f" && { [ "$1" = none ] || printf 'made-up %s of tag A\n' "$f" >"$TARGET/$f"; }
  done
  for f in cp mv sha256sum rm mktemp tr; do ln -sf "$(command -v "$f")" "$HB/$f"; done
  daemon none
}
# daemon HOW [LAST]: the docker stub's reply. `load -i` prints a Loaded image line per reference of tag B but
# HOW, or, when HOW is fail, a line on stdout and on stderr two, the second LAST (unrecognized image format),
# exit 1. `image inspect REF` prints a made-up object, or, when REF is HOW, `[]` and No such image, exit 1.
daemon() {
  printf '%s\n' '#!/bin/sh' 'case "$1 $2" in' "'load -i') [ '$1' != fail ] ||" \
    "  { echo made-up-out; echo made-up-err >&2; printf '%s\n' '${2:-unrecognized image format}' >&2; exit 1; }" \
    "  for r in '$APP_B' '$DB_B' '$PROXY_B'; do [ \"\$r\" = '$1' ] || echo \"Loaded image: \$r\"; done ;;" \
    "'image inspect') [ \"\$3\" != '$1' ] ||" \
    "  { echo '[]'; echo \"Error response from daemon: No such image: \$3\" >&2; exit 1; }; echo '[{\"Id\": \"made-up\"}]' ;;" \
    esac >"$CALLS/docker.reply" && chmod +x "$CALLS/docker.reply"
}
# tool NAME LINE...: the harness's NAME becomes a script of LINE..., in which $real is this machine's NAME.
tool() { rm "$HB/$1" && printf '%s\n' '#!/bin/sh' "real='$(command -v "$1")'" "${@:2}" >"$HB/$1" && chmod +x "$HB/$1"; }
# edit NAME LINE...: in the current directory, MANIFEST without its lines NAME=..., then LINE...
edit() { grep -v "^$1=" MANIFEST >M; [ $# -lt 2 ] || printf '%s\n' "${@:2}" >>M; mv M MANIFEST; }
# second_cp_fails: from its second call on, the harness's cp prints two lines on stderr and exits 1.
second_cp_fails() { tool cp "[ ! -e '$T/cp.once' ] || { echo made-up-x >&2; echo made-up-cp >&2; exit 1; }" ": >'$T/cp.once'" 'exec "$real" "$@"'; }
# A refusal that resumes after a failed write to stderr would install the remaining files.
first_mv_fails() { tool mv '[ ! -e "$TMPDIR/mv.once" ] || exec "$real" "$@"' ': >"$TMPDIR/mv.once"; echo first >&2; exit 1'; }
# state: the deployment directory's listing and the cksum of each of its files.
state() { (cd "$TARGET" && find . | LC_ALL=C sort && find . -type f -exec cksum {} + | LC_ALL=C sort -k 3); }
# load_under SHELL [ARG...]: SHELL runs ./deploy load ARG... from a shell exporting made-up variables, with
# DEPLOY_DIR=$DIR ($TARGET unless set) and stderr as run_err makes it for CLOSE (closed, broken or open).
load_under() {
  run_err "${CLOSE:-}" "${LOAD_ENV[@]}" "DEPLOY_DIR=${DIR:-$TARGET}" "$1" "$TARGET/bundle/deploy" load "${@:2}"
}
# no_leak: no made-up value of the caller's environment or of secrets.env is in the output or a docker call.
no_leak() { local v && for v in made-up-shell made-up-value; do lacks "$T/out" "$v" && lacks "$T/err" "$v" && lacks "$CALLS" "$v"; done; }
# rest: the state without the lines of the three stack files of the deployment directory.
rest() { state | grep -vE '\./(compose\.yaml|compose\.http\.yaml|Caddyfile)$'; }

test_load_checks_loads_and_puts_the_stack_files_in_place_twice_with_the_cleared_environment() {
  local shell start n f before
  for shell in "${SHELLS[@]}"; do
    for start in A none; do
      fresh "$start" && before=$(rest)
      # A move from the system's temporary directory may cross file systems.
      tool mv 'case "$1 $2" in "-f $DEPLOY_DIR"/.load.??????/*) exec "$real" "$@" ;; *) exit 1 ;; esac'
      for n in first second; do
        rm -f "$CALLS"/docker.[0-9]* && load_under "$shell" && set -- "$shell from $start, $n run"
        same "$rc|$(cat "$T/out" "$T/err")|$(calls docker)" "0||4" "$1: exit status, output and docker calls"
        same "$(cat "$CALLS"/docker.{1,2,3,4}.args)" "$(printf '%s\n' load -i "$TARGET/bundle/images.tar" image inspect "$APP_B" \
          image inspect "$DB_B" image inspect "$PROXY_B")" "$1: docker arguments"
        for f in "$CALLS"/docker.*.env; do same "$(sed 's/=.*//' "$f" | LC_ALL=C sort | tr '\n' ' ')" "DOCKER_HOST HOME PATH " "$f"; done
        has "$CALLS/docker.1.env" DOCKER_HOST=unix:///made-up/docker.sock && lacks "$CALLS" made-up-shell && lacks "$CALLS" made-up-value
        for f in "${STACK[@]}"; do cmp "$TARGET/bundle/$f" "$TARGET/$f" || fail "$1: $f"; done
        same "$(rest)" "$before" "$1: the rest of the deployment directory"
      done
    done
  done
  fresh A && target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET" && run bash "$WRAPPER" load # as ./deploy load in bundle/
  same "$rc|$(cat "$T/out" "$T/err")|$(cat "$TARGET"/{compose.yaml,compose.http.yaml,Caddyfile})" \
    "0||$(cat "$TARGET"/bundle/{compose.yaml,compose.http.yaml,Caddyfile})" "the wrapper with local"
  (cd "$TARGET/bundle" && [ "$(sed -n 1,2p "$CALLS/docker.1.args")" = "$(printf 'load\n-i')" ] && cmp "$(sed -n 3p "$CALLS/docker.1.args")" images.tar) ||
    fail "the wrapper with local: docker load did not read the bundle's images.tar"
}

# Each failure is DOCKER CALLS|THE ONE LINE, after "deploy: "|COMMAND, run in bundle/, that makes the step fail.
# From tag A's stack files each also runs with stderr closed and a broken pipe, under the last shell, and the
# rows marked with a final # under every shell. Either way the status is 1 and nothing changes.
test_load_that_fails_a_step_names_it_and_leaves_the_stack_files_that_were_there() {
  local shell start row n text cmd before close modes label x=IMAGES_SHA256 tab && tab=$(printf '\t')
  local h1="images.tar is not loaded: MANIFEST holds no one $x of 64 lowercase hexadecimal characters"
  local h2="images.tar is not loaded: its SHA-256 is not the $x of MANIFEST" l="docker load of images.tar failed:"
  local cases=("0|$h1|rm MANIFEST" "0|$h1|edit $x" "0|$h1|edit $x $x=" "0|$h1|edit $x $x=$SUM_B $x=${SUM_B//?/0}"
    "0|$h1|edit $x $x=$SUM_B $x=$SUM_B" "0|$h1|edit $x $x=$(printf %s "$SUM_B" | tr a-f A-F)" "0|$h1|edit $x $x=${SUM_B:1}"
    "0|$h1|edit $x $x=${SUM_B}0" "0|$h2|rm images.tar" "0|$h2|printf 'Made-up images of tag B\n' >images.tar" "0|$h2|printf X >>images.tar #"
    "0|$h2|tool sha256sum 'echo \"$SUM_B  -\"; exit 1'" "0|$h2|tool sha256sum 'exit 0'"
    "0|$h1|edit $x $x= && tool sha256sum 'exit 0'" "0|$h1|edit $x && tool sha256sum 'exit 0'"
    "0|$h1|edit $x $x=made-up && tool sha256sum 'echo \"made-up  -\"'" "1|$l unrecognized image format|daemon fail"
    "1|$l made-up\\nline|daemon fail 'made-up\\nline'" "1|$l made-up\\cline|daemon fail 'made-up\\cline'"
    "2|the daemon does not list $APP_B after docker load|daemon $APP_B" "3|the daemon does not list $DB_B after docker load|daemon $DB_B"
    "4|the daemon does not list $PROXY_B after docker load|daemon $PROXY_B"
    "4|renaming compose.yaml into place failed: made-up-mv|tool mv 'echo made-up-x >&2; echo made-up-mv >&2; exit 1'"
    "4|renaming compose.yaml into place failed: first|first_mv_fails #"
    "4|copying compose.http.yaml into the deployment directory failed: made-up-cp|second_cp_fails")
  for x in "APP_IMAGE=$APP_B" "DB_IMAGE=$DB_B" "PROXY_IMAGE=$PROXY_B"; do
    n=${x%%=*} && text="images.tar is not loaded: MANIFEST holds no one $n that is one word not starting with -"
    cases+=("0|$text|edit $n" "0|$text|edit $n $n=" "0|$text|edit $n $x $x" "0|$text|edit $n $n=-${x#*=}" "0|$text|edit $n '$x made-up'"
      "0|$text|edit $n '$x${tab}made-up'")
  done
  cases+=("0|${text//PROXY/APP}|edit APP_IMAGE 'APP_IMAGE=--format={{.Id}}' #")
  # A target that is not a regular file: each a directory, then a symlink to a directory, a dangling one and one to a file.
  for x in "${STACK[@]}" "compose.yaml|ln -s backups" "compose.http.yaml|ln -s absent" "Caddyfile|ln -s secrets.env"; do
    n=${x%%|*} && cmd=${x#"$n"} && cmd=${cmd#|} && cmd=${cmd:+$cmd ../$n} &&
      cases+=("4|$n in the deployment directory is not a regular file; nothing is copied|rm -f ../$n && ${cmd:-mkdir ../$n && : >../$n/made-up}$([ "$x" != Caddyfile ] || echo ' #')")
  done
  for shell in "${SHELLS[@]}"; do
    for start in A none; do
      for row in "${cases[@]}"; do
        IFS='|' read -r n text cmd <<<"$row" && modes=
        [ "$start" = none ] || { [ "$shell" != "${SHELLS[*]: -1}" ] && [ "${cmd%#}" = "$cmd" ]; } || modes="closed broken"
        for close in "" $modes; do
          fresh "$start" && (cd "$TARGET/bundle" && eval "$cmd") && before=$(state) || fail "cannot break the fixture: $row"
          CLOSE=$close load_under "$shell" && label="$shell from $start${close:+, stderr $close}, $row" && no_leak
          same "$rc|$(cat "$T/out")|$(wc -l <"$T/err" | tr -d ' ')|$(cat "$T/err")|$(calls docker)|$(state)" \
            "1||$([ -n "$close" ] && echo "0|" || printf '1|deploy: %s' "$text")|$n|$before" "$label: status, output, docker calls, directory"
        done
      done
    done
  done
}

# With stderr a broken pipe, a failed copy and a failed rename each end load with status 1 and nothing changed,
# and the EXIT trap's rm, started after the refusal, finds SIGPIPE at its default: a write of its own to that
# pipe kills it (141).
test_load_refused_on_a_broken_stderr_leaves_sigpipe_at_its_default_for_what_it_starts_after() {
  local shell how before
  for shell in "${SHELLS[@]}"; do
    for how in second_cp_fails "tool mv 'echo made-up-mv >&2; exit 1'"; do
      fresh A && before=$(state) && eval "$how" && rm -f "$T/rm.pipe"
      tool rm '"$real" "$@"; s=$?; (echo made-up >&2)' "echo \$? >'$T/rm.pipe'; exit \$s"
      CLOSE=broken load_under "$shell"
      same "$rc|$(cat "$T/out")|$(cat "$T/rm.pipe")|$(state)" "1||141|$before" "$shell, $how: status, stdout, rm's write, directory"
    done
  done
}

test_load_refuses_invalid_manifest_bytes_before_docker_without_echoing_them() {
  local shell before row name text close
  for shell in "${SHELLS[@]}"; do
    for row in "IMAGES_SHA256=$SUM_B\000junk junk" "APP_IMAGE=$APP_B\033[31mRED\033[0m" "DB_IMAGE=$DB_B\r" \
      "PROXY_IMAGE=$PROXY_B\000junk" "APP_IMAGE=$APP_B+" "APP_IMAGE=$APP_B\377" tr \
      'TAG=bbbbbbbbbbbb\000junk' 'EXTRA=value\000junk' 'EXTRA=value\r'; do
      name=${row%%=*}
      case $name in
        IMAGES_SHA256 | tr) text='holds no one IMAGES_SHA256 of 64 lowercase hexadecimal characters' ;;
        TAG | EXTRA) text='cannot be read or contains a NUL or carriage return' ;;
        *) text="holds no one $name that is one word not starting with -" ;;
      esac
      for close in "" closed broken; do
        fresh A
        if [ "$row" = tr ]; then
          tool tr 'cat; exit 7'
        else
          (cd "$TARGET/bundle" && edit "$name" && printf '%b\n' "$row" >>MANIFEST) || fail "no $row"
        fi
        before=$(state)
        CLOSE=$close load_under "$shell"
        same "$rc|$(calls docker)|$(state)" "1|0|$before" "$shell, $row, $close: status, docker calls and directory"
        [ ! -s "$T/out" ] || fail "$shell, $row: stdout"
        { [ -n "$close" ] || printf 'deploy: images.tar is not loaded: MANIFEST %s\n' "$text"; } |
          cmp -s - "$T/err" || fail "$shell, $row, $close: stderr bytes"
      done
    done
  done
}

test_load_does_not_require_or_parse_the_tag() {
  local shell tag
  for shell in "${SHELLS[@]}"; do
    for tag in '' TAG=other; do
      fresh A && (cd "$TARGET/bundle" && edit TAG ${tag:+"$tag"}) || fail "no manifest"
      load_under "$shell"
      same "$rc|$(cat "$T/out" "$T/err")|$(calls docker)" '0||4' "$shell: $tag"
    done
  done
}

test_load_accepts_the_full_image_reference_alphabet() {
  local shell ref="Registry.example:5000/team_one/${APP_B}@sha256:$PG_DIGEST"
  for shell in "${SHELLS[@]}"; do
    fresh A && (cd "$TARGET/bundle" && edit APP_IMAGE "APP_IMAGE=$ref") || fail "no image"
    load_under "$shell"
    same "$rc|$(cat "$T/out" "$T/err")|$(calls docker)" '0||4' "$shell: valid image"
    has "$CALLS/docker.2.args" "$ref"
  done
}

test_load_stops_on_a_signal_during_mktemp_or_copy_and_removes_the_temporary_directory() {
  local shell before step
  for shell in "${SHELLS[@]}"; do
    for step in mktemp cp; do
      fresh A && before=$(state)
      # The stand-in succeeds after signalling the shell responsible for the EXIT trap.
      tool "$step" 'echo "$0" >>"$TMPDIR/steps.once"' '"$real" "$@" && kill -TERM "$PPID"'
      [ "$step" = cp ] || tool cp 'echo cp >>"$TMPDIR/steps.once"; exec "$real" "$@"'
      tool mv 'echo mv >>"$TMPDIR/steps.once"; exec "$real" "$@"'
      load_under "$shell"
      same "$rc|$(cat "$T/steps.once")|$(cat "$T/out" "$T/err")|$(calls docker)|$(state)" "1|$HB/$step||4|$before" \
        "$shell: status, steps through $step, output, docker calls and directory"
    done
  done
}

test_load_cleans_only_its_own_directory_when_mktemp_fails_or_returns_another_path() {
  local shell before cmd
  for shell in "${SHELLS[@]}"; do
    for cmd in '"$real" "$@"; exit 1' 'echo "$DEPLOY_DIR/backups"; exit 1' 'echo "$DEPLOY_DIR/backups"' \
      'echo "$DEPLOY_DIR/backups/.load.123456"; exit 1'; do
      fresh A && mkdir "$TARGET/backups/.load.123456" && before=$(state) && tool mktemp "$cmd" || fail "no mktemp fixture"
      load_under "$shell"
      same "$rc|$(cat "$T/out" "$T/err")|$(state)" "1|deploy: cannot make a temporary directory in the deployment directory $TARGET|$before" \
        "$shell, $cmd: status, output and directory"
    done
  done
}

test_load_keeps_the_original_status_if_cleanup_fails() {
  local shell status
  for shell in "${SHELLS[@]}"; do
    for status in 0 1; do
      fresh A && tool rm 'echo made-up-rm >&2; exit 7'
      [ "$status" = 0 ] || second_cp_fails
      load_under "$shell"
      same "$rc|$(cat "$T/out")|$(tail -1 "$T/err")" "$status||made-up-rm" "$shell: cleanup after status $status"
      [ "$status" = 0 ] || has "$T/err" "deploy: copying compose.http.yaml"
    done
  done
}

# With stderr open, closed or a broken pipe alike: an argument is refused with status 2 and no docker call;
# an absent deployment directory with status 1, after the four docker calls, and nothing is written in $T or
# elsewhere.
test_load_refuses_an_argument_and_a_deployment_directory_that_is_not_there() {
  local shell close arg before line
  for shell in "${SHELLS[@]}"; do
    for close in "" closed broken; do
      for arg in made-up "--tag bbbbbbbbbbbb"; do
        fresh A && before=$(state) && line=$([ -n "$close" ] || echo "deploy: load takes no argument")
        CLOSE=$close load_under "$shell" $arg
        same "$rc|$(cat "$T/out" "$T/err")|$(calls docker)|$(state)" "2|$line|0|$before" "$shell${close:+, stderr $close}: load $arg"
      done
      fresh A && tool cp 'for a; do :; done' "case \$a in '$T'/*) exec \"\$real\" \"\$@\" ;; esac" "echo \"\$a\" >>'$T/outside'; exit 1"
      before=$(cd "$T" && find . -path ./calls -prune -o -print | grep -vxE '\./(out|err)' | LC_ALL=C sort)
      line=$([ -n "$close" ] || echo "deploy: cannot make a temporary directory in the deployment directory $T/absent")
      DIR=$T/absent CLOSE=$close load_under "$shell"
      same "$rc|$(cat "$T/out" "$T/err")|$(calls docker)" "1|$line|4" "$shell${close:+, stderr $close}: an absent deployment directory"
      same "$(cd "$T" && find . -path ./calls -prune -o -print | grep -vxE '\./(out|err)' | LC_ALL=C sort)" "$before" "$shell: \$T"
    done
  done
}

test_deploy_load_runs_load_once_over_ssh_on_the_destination_and_with_local_in_the_bundle_directory() {
  same "$(sed -n 's/^ *"deploy:load": "\(.*\)",*$/\1/p' "$REPO/package.json")" "bash scripts/deploy/wrapper.sh load" "deploy:load"
  recording_bundle && target DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET" && run bash "$WRAPPER" load
  same "$rc|$(calls ssh)|$(sed -n 2p "$CALLS/ssh.1.args")" "7|1|ops@acceptance.example" "exit status, ssh calls and destination"
  same "$(cat "$T/record.args")" "$(printf '%s\n' "$TARGET/bundle" load)" "over ssh: directory and arguments"
  rm "$T/record.args" && target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET" && run bash "$WRAPPER" load
  same "$rc|$(calls ssh)|$(cat "$T/record.args")" "7|1|$(printf '%s\n' "$TARGET/bundle" load)" "with local"
}
