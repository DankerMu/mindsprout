# scripts/deploy/secrets.test.sh: the bundle command secrets init (design D6, D7) and pnpm deploy:secrets, run
# staged in $TARGET/bundle/ under each shell of load.test.sh, with its tool and state and the check of build.test.sh.
# A test reads only the secrets file init wrote in its own $T, and prints none of its generated values.
SEVEN=(POSTGRES_PASSWORD APP_DB_PASSWORD DATABASE_URL MIGRATION_DATABASE_URL PROVIDER_KEY_ENCRYPTION_SECRET NODE_ENV LOG_LEVEL)
MADE_UP=(made-up-value-4760 made-up-value-4761 made-up-url-4762 made-up-url-4763 made-up-value-4711 made-up-value-4765 made-up-value-4766)
# A URL is built from parts: written whole, it reads as a host name to tree.test.sh.
PG=postgres:// DB=db:5432/mindsprout SECRETS_SH=$REPO/scripts/deploy/secrets.sh CALLER=()

# secrets SHELL ARG...: under umask 022, SHELL runs ./deploy secrets ARG... with DEPLOY_DIR=$DIR ($TARGET unless set),
# the variables CALLER names exported, and stderr as run_err makes it for CLOSE (closed, broken or open).
secrets() { umask 022 && run_err "${CLOSE:-}" "${CALLER[@]}" "DEPLOY_DIR=${DIR:-$TARGET}" "$1" "$TARGET/bundle/deploy" secrets "${@:2}"; }
# value KEY: the value of KEY in the secrets file.
value() { sed -n "s/^$1='\(.*\)'\$/\1/p" "$TARGET/secrets.env"; }
# paths: the names in $T, but the run's output, and in the deployment directory. kept: the secrets file's type, mode
# and checksum.
paths() { ls -A "$T" "$TARGET" | grep -vxE 'out|err'; }
kept() { { ls -ld "$TARGET/secrets.env" | cut -c 1-10 && { [ ! -f "$TARGET/secrets.env" ] || cksum <"$TARGET/secrets.env"; }; } 2>&1 || :; }
# fixture: a deployment directory of bundle/ and a secrets file of mode 600: a key outside the seven, POSTGRES_PASSWORD
# and the encryption secret, made-up values. The harness's od, awk, chmod, mkdir, mktemp and mv.
fixture() {
  local f
  rm -rf "$TARGET" && mkdir "$TARGET" && cp -R "$REPO/deploy/bundle" "$TARGET/bundle" &&
    printf '%s\n' "SITE_ADDRESS='made-up-site-4767'" "${SEVEN[0]}='${MADE_UP[0]}'" "${SEVEN[4]}='${MADE_UP[4]}'" >"$TARGET/secrets.env" &&
    chmod 600 "$TARGET/secrets.env" || fail "no fixture"
  for f in od awk chmod mkdir mktemp mv; do ln -sf "$(command -v "$f")" "$HB/$f"; done
}
# added [TEXT]: each line of TEXT (the secrets file) is KEY='value' ended by a newline, the value of KEY's format of design D6, each URL with
# the password of the secrets file, whose two passwords differ. Sets KEYS to the keys in their order.
added() {
  local line k v re="^([A-Z_]+)='([^']+)'\$" text=${1-$(cat "$TARGET/secrets.env" && echo .)} && KEYS=
  [ $# -eq 1 ] || text=${text%.}
  [ -z "$text" ] || [ "${text: -1}" = $'\n' ] || fail "the lines added end in no newline"
  while IFS= read -r line; do
    [[ $line =~ $re ]] || fail "a line added is not KEY='value'"
    k=${BASH_REMATCH[1]} v=${BASH_REMATCH[2]} && KEYS+="$k "
    case $k in
      *_PASSWORD) [[ $v =~ ^[0-9a-f]{64}$ ]] ;;
      DATABASE_URL) [ "$v" = "${PG}mindsprout_app:$(value APP_DB_PASSWORD)@$DB" ] ;;
      MIGRATION_DATABASE_URL) [ "$v" = "${PG}mindsprout:$(value POSTGRES_PASSWORD)@$DB" ] ;;
      PROVIDER_KEY_ENCRYPTION_SECRET) [[ $v =~ ^[A-Za-z0-9+/]{43}=$ ]] && [ "$(printf %s "$v" | base64 -d | wc -c | tr -d ' ')" = 32 ] ;;
      *) [ "$k=$v" = NODE_ENV=production ] || [ "$k=$v" = LOG_LEVEL=info ] ;;
    esac || fail "$k is not of its format"
  done < <(printf %s "$text")
  [ "$(value POSTGRES_PASSWORD)" != "$(value APP_DB_PASSWORD)" ] || fail "the two passwords are one"
}
# outside LABEL: no file under $T outside the deployment directory holds a value of the secrets file but NODE_ENV and
# LOG_LEVEL, the bytes in hexadecimal of an encryption secret init generated (44 characters of base64), or a made-up
# value of the fixture's file.
outside() {
  local k v
  for k in "${SEVEN[@]:0:5}" bytes; do
    case $k in
      bytes) v=$(value "${SEVEN[4]}") && [[ $v =~ ^[A-Za-z0-9+/]{43}=$ ]] || continue
        v=$(printf %s "$v" | base64 -d | od -A n -t x1 -v | tr -d ' \n') && [ ${#v} -eq 64 ] || fail "$1: the generated secret decodes to no 32 bytes" ;;
      *) v=$(value "$k") && [ -n "$v" ] || fail "$1: the secrets file holds no $k" ;;
    esac
    ! grep -rqF --exclude-dir="${TARGET##*/}" -- "$v" "$T" || fail "$1: $k is outside the deployment directory"
  done
  ! grep -rqE --exclude-dir="${TARGET##*/}" 'made-up-(value|url|site)-' "$T" || fail "$1: a made-up value of the file is outside the deployment directory"
}

# init refuses a deployment directory whose parent is absent and creates nothing. A first init where the deployment
# directory is absent, then where it exists with mode 751 and holds bundle/: it prints nothing and writes the seven keys
# in the order of design D6, mode 600. A second init leaves the file byte for byte, the same inode; over a file of the
# seven with mode 644 it gives mode 600 and changes no byte. No docker call. With od giving the bytes 00 to 1f, the
# passwords are their hexadecimal and the secret their standard base64, computed by hand.
test_secrets_init_creates_the_directory_and_the_seven_keys_and_a_second_init_changes_nothing() {
  local shell before
  for shell in "${SHELLS[@]}"; do
    rm -rf "$T/new" "$TARGET/secrets.env" && DIR=$T/new/ms-target secrets "$shell" init && refused "deploy: cannot create the deployment"
    [[ $rc$(cat "$T/err") == "1deploy: cannot create the deployment directory $T/new/ms-target: "*"No such file or directory" ]] &&
      [ ! -e "$T/new" ] || fail "$shell: an absent parent: status $rc, $(cat "$T/err")"
    mkdir "$T/new" && DIR=$T/new/ms-target secrets "$shell" init
    same "$rc|$(cat "$T/out" "$T/err")|$(ls -ld "$T"/new{,/ms-target{,/secrets.env}} | cut -c 1-10 | tr '\n' ' ')|$(ls -A "$T/new/ms-target")" \
      "0||drwxr-xr-x drwx------ -rw------- |secrets.env" "$shell: an absent directory"
    mv "$T/new/ms-target/secrets.env" "$TARGET/secrets.env" && added
    same "$KEYS" "${SEVEN[*]} " "$shell: the keys of a first init"
    rm "$TARGET/secrets.env" && chmod 751 "$TARGET" && before=$(state) && secrets "$shell" init
    same "$rc|$(cat "$T/out" "$T/err")|$(ls -ld "$TARGET" | cut -c 1-10)|$(state | grep -v secrets.env)" "0||drwxr-x--x|$before" \
      "$shell: an existing directory"
    added && same "$KEYS" "${SEVEN[*]} " "$shell: the keys of init in an existing directory"
    before=$(kept && ls -i "$TARGET/secrets.env" | awk '{ print $1 }') && secrets "$shell" init
    same "$rc|$(cat "$T/out" "$T/err")|$(kept && ls -i "$TARGET/secrets.env" | awk '{ print $1 }')" "0||$before" "$shell: a second init"
    chmod 644 "$TARGET/secrets.env" && secrets "$shell" init
    same "$rc|$(cat "$T/out" "$T/err")|$(kept && ls -i "$TARGET/secrets.env" | awk '{ print $1 }')" "0||$before" "$shell: mode 644"
  done
  same "$(calls docker)" 0 "docker calls"
  rm "$TARGET/secrets.env" && tool od "echo ' $(printf '%02x ' {0..31})'" && secrets sh init
  same "$rc|$(value POSTGRES_PASSWORD)|$(value "${SEVEN[4]}")" "0|$(printf '%02x' {0..31})|AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=" "od giving 00 to 1f"
}

# Over each of the 128 subsets of the seven keys the secrets file holds them, made-up values, after a key outside the
# seven unless the subset is empty, its final newline cut for an odd subset. init refuses a URL whose password key is
# absent, with status 1 and the file as it was; it leaves a file of all seven byte for byte; otherwise the file starts
# with the old lines, each ended by a newline, followed by exactly the missing keys in their order, each of its format.
# sh runs all 128; dash runs five: the empty file, all seven, the secret alone, a URL alone, POSTGRES_PASSWORD and the secret.
test_secrets_init_over_each_subset_of_the_seven_adds_the_missing_keys_or_refuses_a_url_without_its_password() {
  local shell mask i old missing lost paths kept got
  for shell in "${SHELLS[@]}"; do
    for mask in $([ "$shell" = sh ] && seq 0 127 || echo 0 127 16 4 17); do
      old='' missing='' lost='' && ((mask == 0)) || old="SITE_ADDRESS='made-up-site-4767'"$'\n'
      for i in {0..6}; do
        if ((mask >> i & 1)); then old+="${SEVEN[i]}='${MADE_UP[i]}'"$'\n'; else missing+="${SEVEN[i]} "; fi
      done
      (((mask & 6) != 4)) || lost="DATABASE_URL and not APP_DB_PASSWORD"
      [ -n "$lost" ] || (((mask & 9) != 8)) || lost="MIGRATION_DATABASE_URL and not POSTGRES_PASSWORD"
      if ((mask % 2)); then printf %s "${old%$'\n'}"; else printf %s "$old"; fi >"$TARGET/secrets.env"
      chmod 600 "$TARGET/secrets.env" && paths=$(paths) kept=$(kept) && secrets "$shell" init && set -- "$shell, subset $mask"
      if [ -n "$lost" ]; then
        same "$rc|$(cat "$T/out" "$T/err")|$(paths)|$(kept)" \
          "1|deploy: the secrets file holds $lost, which a new password would not match; nothing is written|$paths|$kept" "$1"
      elif [ -z "$missing" ]; then
        same "$rc|$(cat "$T/out" "$T/err")|$(paths)|$(kept)" "0||$paths|$kept" "$1"
      else
        same "$rc|$(cat "$T/out" "$T/err")|$(paths)|$(kept | sed 1q)" "0||$paths|-rw-------" "$1"
        got=$(cat "$TARGET/secrets.env" && echo .) && got=${got%.}
        [ "${got:0:${#old}}" = "$old" ] || fail "$1: the old lines are not the start of the file"
        added "${got:${#old}}" && same "$KEYS" "$missing" "$1: the keys added"
      fi
    done
  done
  same "$(calls docker)" 0 "docker calls"
}

# The four keys app receives from a generated file, the nine optional ones empty, pass the real loadEnv.
test_secrets_init_writes_the_keys_of_app_as_an_environment_loadenv_accepts() {
  (cd "$REPO" && run_host sh scripts/deploy/env-check-build.sh "$T/check" && same "$rc" 0 "the check's build ($(cat "$T/err"))") || exit 1
  ln -s "$REPO/node_modules" "$T/node_modules" && secrets sh init && same "$rc" 0 "init"
  local k app=()
  for k in DATABASE_URL PROVIDER_KEY_ENCRYPTION_SECRET NODE_ENV LOG_LEVEL; do app+=("$k=$(value "$k")"); done
  check "${app[@]}" ADMIN_USERNAME= AI_PROVIDER= AI_MODEL= ANTHROPIC_BASE_URL= ANTHROPIC_API_KEY= OPENAI_BASE_URL= \
    OPENAI_API_KEY= AI_CONTEXT_TOKENS= OTEL_EXPORTER_OTLP_ENDPOINT=
  same "$rc|$(cat "$T/out" "$T/err")" "0|" "the environment check"
}

# /bin/bash as the shell with SHELLOPTS=xtrace exported prints no value (by path: Homebrew's bash, linked to libintl,
# crashes now and then in a forked child that resets the locale). Every tool of the harness PATH but the stubs is a
# link to $T/recorder, which records its arguments and environment and runs the tool of $T/real. After init under each
# shell, from no file, from the fixture's, and from no file with the caller exporting each name init and random_value
# assign, no value of the file is in a record, the output or any file under $T outside the deployment directory, and
# the file renamed into place was made in the deployment directory.
test_secrets_init_puts_no_value_in_an_argument_an_environment_or_a_file_outside_the_deployment_directory() {
  local shell start t real
  [ ! -x /bin/bash ] || { fixture && rm "$TARGET/secrets.env" &&
    run SHELLOPTS=xtrace "DEPLOY_DIR=$TARGET" /bin/bash "$TARGET/bundle/deploy" secrets init
    same "$rc|$(cat "$T/out")" "0|" "/bin/bash with SHELLOPTS=xtrace" && outside "/bin/bash with SHELLOPTS=xtrace"; }
  mkdir "$T/real" && for t in "$HB"/*; do real=$(readlink "$t") && [ "${real##*/}" = stub.sh ] || ln -s "$real" "$T/real/${t##*/}"; done
  printf '%s\n' '#!/bin/sh' "printf '%s\n' \"\$0\" \"\$@\" >>'$T/record.args'" "'$(command -v env)' >>'$T/record.env'" \
    "exec '$T/real/'\"\${0##*/}\" \"\$@\"" >"$T/recorder" && chmod +x "$T/recorder" || fail "no recorder"
  for shell in "${SHELLS[@]}"; do
    for start in none fixture exported; do
      fixture && { [ "$start" = fixture ] || rm "$TARGET/secrets.env"; } && rm -f "$T"/record.* && CALLER=()
      for t in "$T"/real/*; do ln -sf "$T/recorder" "$HB/${t##*/}"; done
      [ "$start" != exported ] || for t in have old new pg ap nl line key value url out tmp hex b64; do CALLER+=("$t=made-up-caller-4769"); done
      secrets "$shell" init && same "$rc|$(cat "$T/out" "$T/err")" "0|" "$shell from $start: init"
      grep -qx "$HB/od" "$T/record.args" || fail "$shell from $start: od was not recorded"
      same "$(grep -A 3 -x "$HB/mv" "$T/record.args" | sed -n '3s#/[^/]*$##p')" "$TARGET" "$shell from $start: the renamed file's directory"
      outside "$shell from $start"
    done
  done
}

# Each refusal is SETUP|STATUS|THE LINE after "deploy: "|ARGUMENTS of secrets; SETUP runs in the fixture's deployment
# directory. Under each shell, and with stderr closed and a broken pipe under the last: nothing on stdout, the line (a
# pattern) or nothing, no docker call, no value in the line, and the file, its mode and the names in $T and the
# deployment directory as they were.
test_secrets_refusals_leave_the_file_and_every_name_as_they_were() {
  local c="secrets takes the subcommand init" a="secrets init takes no argument" s="the secrets file is a symlink; nothing is written"
  local g="cannot generate APP_DB_PASSWORD from the system's random source; nothing is written" shell row close setup n text args paths kept i add=()
  for i in 1 2 3 5 6; do add+=("${SEVEN[i]}='${MADE_UP[i]}'"); done
  local rows=("|2|$c|" "|2|$c|set OPENAI_API_KEY made-up-value-4771" "|2|$c|list" "|2|$c|made-up-4772 init" "|2|$a|init made-up-4773"
    "|2|$a|init --force" "printf '# made-up\n' >>secrets.env|2|line 4 of the secrets file is not KEY='value'|init"
    "rm secrets.env && mkdir secrets.env|2|cannot read the secrets file|init" "chmod 000 secrets.env|2|cannot read the secrets file|init"
    "mv secrets.env made-up && ln -s made-up secrets.env|2|$s|init" "rm secrets.env && ln -s absent secrets.env|2|$s|init"
    "tool od 'exit 1'|1|$g|init" "tool od 'exit 0'|1|$g|init" "rm '$HB/od'|1|$g|init" "tool od \"echo ' $(printf '4F %.0s' {1..32})'\"|1|$g|init"
    "tool od 'exec \"\$real\" -A n -N 31 -t x1 -v /dev/urandom'|1|$g|init"
    "rm secrets.env && tool awk 'exit 1'|1|${g/APP_DB_PASSWORD/PROVIDER_KEY_ENCRYPTION_SECRET}|init"
    "tool mktemp 'echo made-up-mktemp >&2; exit 1'|1|cannot make a temporary file in the deployment directory $TARGET: made-up-mktemp|init"
    "tool mktemp 'echo \"\${1%/*}/absent/made-up\"'|1|writing the secrets file failed: *absent/made-up*|init"
    "tool mv 'echo made-up-x >&2; echo made-up-mv >&2; exit 1'|1|renaming the secrets file into place failed: made-up-mv|init"
    "printf '%s\n' \"\${add[@]}\" >>secrets.env && tool chmod 'echo made-up-chmod >&2; exit 1'|1|giving the secrets file mode 600 failed: made-up-chmod|init")
  for shell in "${SHELLS[@]}"; do
    for row in "${rows[@]}"; do
      IFS='|' read -r setup n text args <<<"$row"
      for close in "" $([ "$shell" != "${SHELLS[*]: -1}" ] || echo closed broken); do
        fixture && (cd "$TARGET" && eval "$setup") && paths=$(paths) kept=$(kept) || fail "cannot break the fixture: $row"
        CLOSE=$close secrets "$shell" $args && set -- "$shell${close:+, stderr $close}, $row"
        if [ -n "$close" ]; then [ ! -s "$T/err" ]; else [ "$(wc -l <"$T/err")" -eq 1 ] && [[ $(cat "$T/err") == "deploy: "$text ]]; fi ||
          fail "$1: stderr ($(cat "$T/err"))"
        same "$rc|$(cat "$T/out")|$(calls docker)|$(paths)|$(kept)" "$n||0|$paths|$kept" "$1: status, stdout, docker calls, names, file"
        ! grep -qE 'made-up-(value|url|site)|[0-9a-f]{64}|[A-Za-z0-9+/]{43}=' "$T/err" || fail "$1: a value in the line"
      done
    done
  done
}

# A TERM sent by mktemp once it made the file, or by mv once the rename started, ends init with a non-zero status, the
# file as it was and no temporary file.
test_secrets_init_stopped_by_a_signal_while_it_renames_leaves_the_file_and_no_temporary_file() {
  local shell f paths kept
  for shell in "${SHELLS[@]}"; do
    for f in mktemp mv; do
      fixture && rm -f "$T/home/once" && paths=$(paths) kept=$(kept) || fail "no fixture"
      if [ $f = mktemp ]; then tool mktemp ": >'$T/home/once'" '"$real" "$@"; kill -TERM $PPID'; else tool mv ": >'$T/home/once'" 'kill -TERM $PPID; exit 1'; fi
      secrets "$shell" init
      same "$([ "$rc" -ne 0 ] && [ -e "$T/home/once" ] && echo stopped)|$(cat "$T/out")|$(paths)|$(kept)" "stopped||$paths|$kept" \
        "$shell: status after $f started, stdout, names and file"
    done
  done
}

# pnpm deploy:secrets init runs ./deploy secrets init once, with what follows init, over ssh on the destination and with
# local in the staged target, where the file appears with mode 600 and no value is outside the deployment directory.
test_deploy_secrets_runs_init_once_over_ssh_and_with_local() {
  same "$(sed -n 's/^ *"deploy:secrets": "\(.*\)",*$/\1/p' "$REPO/package.json")" "bash scripts/deploy/secrets.sh" "deploy:secrets"
  recording_bundle && target DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET" && run bash "$SECRETS_SH" init
  same "$rc|$(cat "$T/out" "$T/err")|$(calls ssh)|$(sed -n 2p "$CALLS/ssh.1.args")|$(cat "$T/record.args")" \
    "7|$(printf '%s\n' recorded-out recorded-err)|1|ops@acceptance.example|$(printf '%s\n' "$TARGET/bundle" secrets init)" "over ssh"
  run bash "$SECRETS_SH" init made-up-4781
  same "$rc|$(calls ssh)|$(cat "$T/record.args")" "7|2|$(printf '%s\n' "$TARGET/bundle" secrets init made-up-4781)" "over ssh, an argument"
  fixture && rm "$TARGET/secrets.env" "$T/record.args" "$CALLS"/ssh.* && target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET" &&
    run bash "$SECRETS_SH" init
  same "$rc|$(cat "$T/out" "$T/err")|$(kept | sed 1q)|$(calls ssh)" "0||-rw-------|0" "with local"
  outside "with local"
}

# Every other subcommand, or none, is refused by the wrapper with one fixed line before it reads the target, with the
# ssh target and with none: no ssh call, no bundle command, no argument echoed, a non-zero status whether stderr is
# open, closed or a broken pipe.
test_deploy_secrets_refuses_every_subcommand_but_init_before_it_reads_the_target() {
  local conf args close
  recording_bundle
  for conf in DEPLOY_SSH=ops@acceptance.example ""; do
    rm -rf deploy && { [ -z "$conf" ] || target "$conf" "DEPLOY_DIR=$TARGET"; }
    for args in "" set "set OPENAI_API_KEY made-up-value-4782" list made-up-4783 "--from-env MADE_UP_4784 init"; do
      for close in "" closed broken; do
        run_err "$close" bash "$SECRETS_SH" $args
        same "$([ "$rc" -ne 0 ] && echo refused)|$(cat "$T/out" "$T/err")|$(calls ssh)|$([ ! -e "$T/record.args" ] || echo ran)" \
          "refused|$([ -n "$close" ] || echo "pnpm deploy:secrets takes the subcommand init")|0|" "${conf:-no target}, [$args], stderr ${close:-open}"
      done
    done
  done
}
