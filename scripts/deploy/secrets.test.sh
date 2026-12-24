# scripts/deploy/secrets.test.sh: the bundle command secrets init, set and list (design D6, D7) and pnpm deploy:secrets,
# run staged in $TARGET/bundle/ under each shell of load.test.sh, with its tool and state and the check of build.test.sh.
# A test reads only the secrets file init wrote in its own $T, and prints none of its generated values.
SEVEN=(POSTGRES_PASSWORD APP_DB_PASSWORD DATABASE_URL MIGRATION_DATABASE_URL PROVIDER_KEY_ENCRYPTION_SECRET NODE_ENV LOG_LEVEL)
MADE_UP=(made-up-value-4760 made-up-value-4761 made-up-url-4762 made-up-url-4763 made-up-value-4711 made-up-value-4765 made-up-value-4766)
# A URL is built from parts: written whole, it reads as a host name to tree.test.sh.
PG=postgres:// DB=db:5432/mindsprout SECRETS_SH=$REPO/scripts/deploy/secrets.sh CALLER=()

# secrets SHELL ARG...: under umask 022, SHELL runs ./deploy secrets ARG... with DEPLOY_DIR=$DIR ($TARGET unless set),
# then the variables CALLER names exported, and stderr as run_err makes it for CLOSE (closed, broken or open).
secrets() { umask 022 && run_err "${CLOSE:-}" "DEPLOY_DIR=${DIR:-$TARGET}" "${CALLER[@]}" "$1" "$TARGET/bundle/deploy" secrets "${@:2}"; }
# value KEY: the value of KEY in the secrets file.
value() { sed -n "s/^$1='\(.*\)'\$/\1/p" "$TARGET/secrets.env"; }
# paths: the names in $T, but the run's output, and in the deployment directory. kept: the secrets file's type, mode
# and checksum.
paths() { ls -A "$T" "$TARGET" | grep -vxE 'out|err'; }
kept() { { ls -ld "$TARGET/secrets.env" | cut -c 1-10 && { [ ! -f "$TARGET/secrets.env" ] || cksum <"$TARGET/secrets.env"; }; } 2>&1 || :; }
# fixture: a deployment directory of bundle/ and a secrets file of mode 600: a key outside the seven, POSTGRES_PASSWORD
# and the encryption secret, made-up values. The harness's od, awk, chmod, mkdir, mktemp, mv and stty.
fixture() {
  local f
  rm -rf "$TARGET" && mkdir "$TARGET" && cp -R "$REPO/deploy/bundle" "$TARGET/bundle" &&
    printf '%s\n' "SITE_ADDRESS='made-up-site-4767'" "${SEVEN[0]}='${MADE_UP[0]}'" "${SEVEN[4]}='${MADE_UP[4]}'" >"$TARGET/secrets.env" &&
    chmod 600 "$TARGET/secrets.env" || fail "no fixture"
  for f in od awk chmod mkdir mktemp mv stty; do ln -sf "$(command -v "$f")" "$HB/$f"; done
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

# Over init's file, its last newline cut, set writes under each shell the plain settings from an argument, each API key
# from its variable and from a pipe of two lines. Each run prints nothing and leaves a file of mode 600 ended by a newline,
# the key's one line KEY='value' where the key was or else last, every other line as it was. list prints the eighteen keys.
test_secrets_set_writes_one_line_in_place_and_list_names_the_eighteen_keys() {
  local shell row k v n before f=$TARGET/secrets.env rows=(a:AI_MODEL=made-up-model a:LOG_LEVEL=warn a:SITE_ADDRESS=localhost
    a:LISTEN=loopback:8443 a:ADMIN_USERNAME=made-up-admin a:AI_PROVIDER=openai a:ANTHROPIC_BASE_URL=https://made-up.example/v1
    a:OPENAI_BASE_URL=http://localhost:4000/v1 a:AI_CONTEXT_TOKENS=128000 a:OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
    'v:OPENAI_API_KEY=made-up$value#4711' p:ANTHROPIC_API_KEY=made-up-value-4851 p:OPENAI_API_KEY=made-up-value-4852
    v:ANTHROPIC_API_KEY=made-up-value-4853 a:SITE_ADDRESS=mindsprout.corp.example)
  for shell in "${SHELLS[@]}"; do
    fixture && secrets "$shell" init && before=$(cat "$f") && printf %s "$before" >"$f" || fail "$shell: no file of init"
    for row in "${rows[@]}"; do
      k=${row#?:} && v=${k#*=} k=${k%%=*} before=$(cat "$f") n=$(grep -n "^$k=" "$f" | cut -d: -f1) CALLER=() && set --
      [ "${row%%:*}" != v ] || CALLER=("DEPLOY_SECRET_$k=$v")
      [ "${row%%:*}" != a ] || set -- "$v"
      secrets "$shell" set "$k" "$@" < <([ "${row%%:*}" != p ] || printf '%s\n' "$v" made-up-value-4854)
      same "$rc|$(cat "$T/out" "$T/err")|$(kept | sed 1q)|$(tail -c 1 "$f" | od -A n -t x1 | tr -d ' ')" "0||-rw-------|0a" "$shell, $row"
      same "$(grep -n "^$k=" "$f")" "${n:-$(wc -l <"$f" | tr -d ' ')}:$k='$v'" "$shell, $row"
      [ "$(grep -v "^$k=" "$f")" = "$(grep -v "^$k=" <<<"$before")" ] || fail "$shell: set $k changed another key"
    done
    secrets "$shell" list </dev/null
    same "$rc|$(cat "$T/err")|$(cat "$T/out")" "0||$(cut -d= -f1 "$f")" "$shell: list"
    same "$(sort "$T/out" | tr '\n' ' ')" "$(printf '%s\n' "${SEVEN[@]}" "${rows[@]#?:}" | sed 's/=.*//' | sort -u | tr '\n' ' ')" "$shell: the keys"
  done
  same "$(calls docker)" 0 "docker calls"
}

# Each row is CALLER|ARGUMENTS of set|STANDARD INPUT, a printf format|THE VALUE written, or ! for a refusal that names
# the key|WHAT STANDARD INPUT THEN HOLDS, read on from where set left the file. Under each shell: nothing on stdout, the
# value written, or a refusal with the file as it was.
test_secrets_set_takes_the_argument_then_the_variable_then_the_first_line_of_standard_input() {
  local shell row env args input want left got kept k=DEPLOY_SECRET_OPENAI_API_KEY && local rows=(
    "DEPLOY_SECRET_AI_MODEL=made-up-model-b|AI_MODEL made-up-model-a|made-up-model-c\n|made-up-model-a|made-up-model-c"
    "$k=made-up-value-4711|OPENAI_API_KEY|made-up-value-4861\n|made-up-value-4711|made-up-value-4861"
    "$k=|OPENAI_API_KEY|made-up-value-4711\n|made-up-value-4711|" "|OPENAI_API_KEY|made-up-value-4711|made-up-value-4711|"
    "|OPENAI_API_KEY|made-up-value-4711\nmade-up-second-line\n|made-up-value-4711|made-up-second-line"
    "|OPENAI_API_KEY||!|" "OPENAI_API_KEY=made-up-value-4711|OPENAI_API_KEY||!|" "|OPENAI_API_KEY|\nmade-up-value-4862\n|!|made-up-value-4862"
    "|OPENAI_API_KEY|made-up-value-4863\r\n|!|")
  for shell in "${SHELLS[@]}"; do
    # A read-only export catches touching the environment before the missing-file check.
    run "DEPLOY_DIR=$T/absent" "$k=made-up-value-4864" "$shell" -c 'readonly DEPLOY_SECRET_OPENAI_API_KEY; . "$0"' "$TARGET/bundle/deploy" secrets set OPENAI_API_KEY
    refused 'secrets init'
    for row in "${rows[@]}"; do
      IFS='|' read -r env args input want left <<<"$row" && set -- "$shell, $row"
      fixture && kept=$(kept) && printf "$input" >"$T/in" && exec 3<"$T/in" && read -ra CALLER <<<"$env" || fail "$1: no fixture"
      secrets "$shell" set $args <&3; got='' && IFS= read -r got <&3; exec 3<&-
      if [ "$want" = ! ]; then refused "${args%% *}" && lacks "$T/err" made-up && same "$(kept)" "$kept" "$1: the file"
      else same "$rc|$(cat "$T/out" "$T/err")|$(value "${args%% *}")" "0||$want" "$1"; fi
      same "$got" "$left" "$1: what standard input holds"
    done
  done
}

# SITE_ADDRESS takes a host name or a dotted IPv4 address, LISTEN loopback:<port> with a port from 1024 to 65535, and
# each no other value: a refusal has status 2 and the one fixed line of its key, and leaves the file as it was.
test_secrets_set_takes_a_site_address_and_a_listen_of_one_shape() {
  local shell row k v n kept l=$(printf 'a%.0s' {1..63}) && local -A m=([SITE_ADDRESS]="a host name or a dotted IPv4 address"
    [LISTEN]="'loopback:<port>' with a port from 1024 to 65535") && local site=(https://mindsprout.corp.example mindsprout.corp.example:8443
    mindsprout.corp.example/x 'mind sprout.example' '{made-up}' a,b.example '*.corp.example' a..b .a a. -a a- a-.b a.-b a_b
    "caf$(printf '\303\251').example" "$l.$l.$l.${l:1}" "${l}a.example" '[::1]' ::1 256.1.1.$((1)) 1.2.$((3)) 01.2.3.$((4))
    1.2.3.$((4)).5) listen=(loopback:1023 loopback:65536 loopback:https 8443 0.0.0.$((0)):8443 loopback:08443 loopback: LOOPBACK:8443
    'loopback:8443 ' loopback:99999)
  local rows=(0:SITE_ADDRESS={localhost,mindsprout.corp.example,10.0.0.$((5)),a,x-1.y2,255.255.255.$((255)),"$l.$l.$l.${l:2}"}
    0:LISTEN=loopback:{1024,8443,65535} "${site[@]/#/2:SITE_ADDRESS=}" "${listen[@]/#/2:LISTEN=}")
  for shell in "${SHELLS[@]}"; do
    fixture
    for row in "${rows[@]}"; do
      n=${row%%:*} k=${row#?:} && v=${k#*=} k=${k%%=*} kept=$(kept) && secrets "$shell" set "$k" "$v" </dev/null
      if [ "$n" = 0 ]; then same "$rc|$(cat "$T/out" "$T/err")|$(value "$k")" "0||$v" "$shell: $k=$v"
      else same "$rc|$(cat "$T/out" "$T/err")|$(kept)" "2|deploy: $k is not ${m[$k]}|$kept" "$shell: $k=$v"; fi
    done
  done
}

# python3 -c "$PTY" MODE TEXT OUT ARG...: runs ARG..., stdin and stderr a new terminal, stdout OUT (10 s at most); prints its
# status, whether the echo was off at the prompt and on at the end, and what the terminal showed. MODE type types TEXT at the
# prompt, enter only Enter, INT and TERM send that signal there; none types TEXT before ARG... starts and waits for no prompt.
PTY='import os, select, signal, sys, termios, time
mode, text, m, s = sys.argv[1], sys.argv[2].encode() + b"\n", *os.openpty()
if mode == "none": os.write(m, text)
pid = os.fork()
if pid == 0:
    os.setpgid(0, 0); os.dup2(s, 0); os.dup2(s, 2)
    os.dup2(os.open(sys.argv[3], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 1); os.execv(sys.argv[4], sys.argv[4:])
shown, st, end, echo = [b""], None, time.time() + 10, lambda: termios.tcgetattr(s)[3] & termios.ECHO != 0
def more(t):  # reads what the terminal shows until it shows nothing for t seconds or ends
    while select.select([m], [], [], t)[0] and shown.append(os.read(m, 1024)) is None and shown[-1]: pass
while mode != "none" and b": " not in b"".join(shown) and time.time() < end: more(0.05)
off = not echo()
if mode in ("type", "enter"): os.write(m, text if mode == "type" else b"\n")
if mode in ("INT", "TERM"): os.killpg(pid, getattr(signal, "SIG" + mode))
while st is None and time.time() < end: more(0.05); p, w = os.waitpid(pid, os.WNOHANG); st = os.waitstatus_to_exitcode(w) if p else None
while not echo() and time.time() < end: time.sleep(0.05)
if st is None: os.killpg(pid, signal.SIGKILL)
more(0.1); print(st, int(off), int(echo()), flush=True); os.write(1, b"".join(shown))'

# In a terminal (python3's pty, on macOS and Ubuntu), set without its variable prompts
# with the key's name and reads the value without echo; Enter alone, INT, TERM and an stty that cannot turn the echo off are
# refused. With the variable, or before init, no prompt and nothing read. Each leaves the echo on and no temporary file.
test_secrets_set_in_a_terminal_prompts_without_echo_and_turns_the_echo_on_again() {
  python3 -m venv --without-pip "$T/pty" || fail "cannot create the virtual environment for the terminal test"
  local shell row mode want got kept paths st off on rows=("type|0 1 1|made-up-value-4741" "enter|2 1 1|" "INT|- 1 1|" "TERM|- 1 1|"
    "variable|0 0 1|made-up-value-4742" "stty|2 0 1|" "before|1 0 1|")
  for shell in "${SHELLS[@]}"; do
    for row in "${rows[@]}"; do
      IFS='|' read -r mode want _ <<<"$row" && set -- "$shell, $mode" && fixture && CALLER=()
      case $mode in variable) CALLER=(DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4742) ;; before) rm "$TARGET/secrets.env" ;;
        stty) tool stty '[ "$1" != -echo ] || exit 1' 'exec "$real" "$@"' ;; esac
      kept=$(kept) paths=$(paths) && got=$("$T/pty/bin/python3" -c "$PTY" "$(case $mode in type | enter | INT | TERM) echo "$mode" ;; *) echo none ;; esac)" \
        made-up-value-4741 "$T/out" /usr/bin/env -i "PATH=$HB" "HOME=$T/home" "${CALLER[@]}" "DEPLOY_DIR=$TARGET" "$shell" \
        "$TARGET/bundle/deploy" secrets set OPENAI_API_KEY) && read -r st off on <<<"$got" || fail "$1: python3 failed"
      case $mode in INT | TERM) [[ $st =~ ^-?[1-9][0-9]*$ ]] && st=- ;; esac
      same "$st $off $on|$(cat "$T/out")|$(paths)" "$want||$paths" "$1: status, echo off at the prompt and on at the end, stdout, names"
      case $mode in type | enter | INT | TERM) [[ $got == *OPENAI_API_KEY* && $got != *made-up-value-4741* ]] ;;
        stty) [[ $got == *'cannot turn the echo of the terminal off: OPENAI_API_KEY is not read'* ]] ;;
        variable | before) [[ $got != *OPENAI_API_KEY* && $got != *made-up-value-4742* ]] ;; esac ||
        fail "$1: the terminal showed [$got]"
      case $mode in type | variable) same "$(value OPENAI_API_KEY)" "${row##*|}" "$1: the value" ;; *) same "$(kept)" "$kept" "$1: the file" ;; esac
    done
  done
}

# /bin/bash as the shell with SHELLOPTS=xtrace exported prints no value (by path: Homebrew's bash, linked to libintl,
# crashes now and then in a forked child that resets the locale). Every tool of the harness PATH but the stubs is a
# link to $T/recorder, which records its arguments and environment and runs the tool of $T/real. Under each shell and
# /bin/bash with SHELLOPTS=allexport, from no file and from the fixture's, each also with the caller exporting each name
# init, set and their helpers assign: after init and set from a variable beside another DEPLOY_SECRET_ one, a pipe and an
# argument, no value is in a record, the output or a file under $T outside the deployment directory, where init renames.
test_secrets_init_and_set_put_no_value_in_an_argument_an_environment_or_a_file_outside_the_deployment_directory() {
  local shell start t real sh
  [ ! -x /bin/bash ] || { fixture && rm "$TARGET/secrets.env" &&
    run SHELLOPTS=xtrace "DEPLOY_DIR=$TARGET" /bin/bash "$TARGET/bundle/deploy" secrets init
    same "$rc|$(cat "$T/out")" "0|" "/bin/bash with SHELLOPTS=xtrace" && outside "/bin/bash with SHELLOPTS=xtrace"
    run SHELLOPTS=xtrace "DEPLOY_DIR=$TARGET" DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4830 /bin/bash "$TARGET/bundle/deploy" \
      secrets set OPENAI_API_KEY </dev/null
    same "$rc|$(cat "$T/out")" "0|" "set under /bin/bash with SHELLOPTS=xtrace" && outside "set under /bin/bash with SHELLOPTS=xtrace"; }
  mkdir "$T/real" && for t in "$HB"/*; do real=$(readlink "$t") && [ "${real##*/}" = stub.sh ] || ln -s "$real" "$T/real/${t##*/}"; done
  printf '%s\n' '#!/bin/sh' "printf '%s\n' \"\$0\" \"\$@\" >>'$T/record.args'" "'$(command -v env)' >>'$T/record.env'" \
    "exec '$T/real/'\"\${0##*/}\" \"\$@\"" >"$T/recorder" && chmod +x "$T/recorder" || fail "no recorder"
  for shell in "${SHELLS[@]}" /bin/bash+allexport; do
    for start in none fixture exported "exported fixture"; do
      fixture && { [[ $start == *fixture ]] || rm "$TARGET/secrets.env"; } && rm -f "$T"/record.* && CALLER=() sh=${shell%+*}
      for t in "$T"/real/*; do ln -sf "$T/recorder" "$HB/${t##*/}"; done
      [ "$sh" = "$shell" ] || CALLER=(SHELLOPTS=allexport)
      [[ $start != exported* ]] || CALLER+=($(printf '%s=made-up-caller-4769 ' have old new pg ap nl line key value url out tmp hex b64 secret saved found cr port v l))
      [ "$sh" != sh ] || sh=$T/real/sh # the shell's own arguments hold the value of AI_MODEL: it is not recorded
      secrets "$sh" init && same "$rc|$(cat "$T/out" "$T/err")" "0|" "$shell from $start: init"
      grep -qx "$HB/od" "$T/record.args" || fail "$shell from $start: od was not recorded"
      same "$(grep -A 3 -x "$HB/mv" "$T/record.args" | sed -n '3s#/[^/]*$##p')" "$TARGET" "$shell from $start: the renamed file's directory"
      CALLER+=(DEPLOY_SECRET_OPENAI_API_KEY=made-up-value-4831 DEPLOY_SECRET_made_up=made-up-value-4832)
      secrets "$sh" set OPENAI_API_KEY </dev/null && secrets "$sh" set ANTHROPIC_API_KEY < <(echo made-up-value-4833) &&
        secrets "$sh" set AI_MODEL made-up-value-4834 </dev/null && same "$rc|$(cat "$T/out" "$T/err")" "0|" "$shell from $start: set"
      same "$(value OPENAI_API_KEY) $(value ANTHROPIC_API_KEY) $(value AI_MODEL)" \
        "made-up-value-4831 made-up-value-4833 made-up-value-4834" "$shell from $start: the keys set"
      outside "$shell from $start"
    done
  done
}

# Each refusal is SETUP|STATUS|THE LINE after "deploy: "|ARGUMENTS of secrets, words to eval, those of the form NAME=value
# exported first; SETUP runs in the fixture's deployment directory. Under each shell, and with stderr closed and a broken
# pipe under the last: nothing on stdout, the line (a pattern) or nothing, no docker call, no value in the line, the line
# waiting on standard input not read, and the file, its mode and the names in $T and the deployment directory as they were.
test_secrets_refusals_leave_the_file_and_every_name_as_they_were() {
  local c="secrets takes the subcommand init, set or list" a="secrets init takes no argument" s="the secrets file is a symlink; nothing is written"
  local g="cannot generate APP_DB_PASSWORD from the system's random source; nothing is written" shell row close setup n text args paths kept i k
  local w="secrets set takes a key of capital letters, digits and underscores and, for a plain setting, a value" left add=() argv=()
  local o="is not a key secrets set writes" p="is a secret key, whose value is never an argument; nothing is read" sa="set AI_MODEL made-up-value-4870"
  local e="there is no secrets file in the deployment directory: run secrets init first" k2=DEPLOY_SECRET_OPENAI_API_KEY
  local v="the value of AI_MODEL is empty or holds a single quote, a backslash, a carriage return or a line break"
  for i in 1 2 3 5 6; do add+=("${SEVEN[i]}='${MADE_UP[i]}'"); done
  local files=("printf '# made-up\n' >>secrets.env|2|line 4 of the secrets file is not KEY='value'" "chmod 000 secrets.env|2|cannot read the secrets file"
    "rm secrets.env && mkdir secrets.env|2|cannot read the secrets file" "mv secrets.env made-up && ln -s made-up secrets.env|2|$s"
    "rm secrets.env && ln -s absent secrets.env|2|$s")
  local steps=("tool mktemp 'echo made-up-mktemp >&2; exit 1'|1|cannot make a temporary file in the deployment directory $TARGET: made-up-mktemp"
    "tool mktemp 'echo \"\${1%/*}/absent/made-up\"'|1|writing the secrets file failed: *absent/made-up*"
    "tool mv 'echo made-up-x >&2; echo made-up-mv >&2; exit 1'|1|renaming the secrets file into place failed: made-up-mv")
  local rows=("|2|$c|" "|2|$c|made-up-4772 init" "|2|$c|rotate" "|2|$a|init made-up-4773" "|2|$a|init --force" "${files[@]/%/|init}"
    "${files[@]/%/|$sa}" "${files[@]/%/|list}" "${steps[@]/%/|init}" "${steps[@]/%/|$sa}" "|2|secrets list takes no argument|list made-up-value-4871"
    "tool od 'exit 1'|1|$g|init" "tool od 'exit 0'|1|$g|init" "rm '$HB/od'|1|$g|init" "tool od \"echo ' $(printf '4F %.0s' {1..32})'\"|1|$g|init"
    "tool od 'exec \"\$real\" -A n -N 31 -t x1 -v /dev/urandom'|1|$g|init"
    "rm secrets.env && tool awk 'exit 1'|1|${g/APP_DB_PASSWORD/PROVIDER_KEY_ENCRYPTION_SECRET}|init"
    "printf '%s\n' \"\${add[@]}\" >>secrets.env && tool chmod 'echo made-up-chmod >&2; exit 1'|1|giving the secrets file mode 600 failed: made-up-chmod|init"
    "|2|$w|set" "|2|$w|$sa x" "|2|$w|set ai_model made-up-value-4873" "|2|$w|set 9AI x" "|2|$w|set 'AI MODEL' x" "|2|$w|set ''"
    "|2|$w|set made-up-value-4874" "|2|NOT_A_KEY $o|set NOT_A_KEY made-up-value-4875" "|2|COMPOSE_PROJECT_NAME $o|set COMPOSE_PROJECT_NAME made-up-value-4876"
    "printf \"NODE_ENV='production'\\n\" >>secrets.env|2|NODE_ENV $o|set NODE_ENV development" "|2|ANTHROPIC_API_KEY $p|set ANTHROPIC_API_KEY made-up-value-4711"
    "|2|OPENAI_API_KEY $p|$k2=made-up-value-4877 set OPENAI_API_KEY made-up-value-4771" "rm secrets.env|1|$e|$k2=made-up-value-4711 set OPENAI_API_KEY"
    "rm secrets.env|1|$e|$sa" "rm secrets.env|1|$e|list" "|1|$e|DEPLOY_DIR='$T/absent' $k2=made-up-value-4711 set OPENAI_API_KEY"
    "|1|$e|DEPLOY_DIR='$T/absent' list" "|2|$v|set AI_MODEL ''" "|2|$v|set AI_MODEL 'made-up\\value-4878'"
    "|2|$v|set AI_MODEL \"\$(printf 'made-up-value-4879\\r')\"" "|2|${v/AI_MODEL/OPENAI_API_KEY}|$k2=made-up\\'value-4711 set OPENAI_API_KEY"
    "|2|${v/AI_MODEL/OPENAI_API_KEY}|$k2=\$'made-up-value-4880\\nx' set OPENAI_API_KEY")
  for k in "${SEVEN[@]:0:5}"; do rows+=("|2|$k $o|DEPLOY_SECRET_$k=made-up-value-4711 set $k"); done
  printf 'made-up-value-4799\n' >"$T/in"
  for shell in "${SHELLS[@]}"; do
    for row in "${rows[@]}"; do
      IFS='|' read -r setup n text args <<<"$row" && eval "argv=($args)" && CALLER=()
      while [[ ${argv[0]:-} == *=* ]]; do CALLER+=("${argv[0]}") && argv=("${argv[@]:1}"); done
      for close in "" $([ "$shell" != "${SHELLS[*]: -1}" ] || echo closed broken); do
        fixture && (cd "$TARGET" && eval "$setup") && paths=$(paths) kept=$(kept) && exec 3<"$T/in" || fail "cannot break the fixture: $row"
        CLOSE=$close secrets "$shell" "${argv[@]}" <&3; IFS= read -r left <&3; exec 3<&-; set -- "$shell${close:+, stderr $close}, $row"
        if [ -n "$close" ]; then [ ! -s "$T/err" ]; else [ "$(wc -l <"$T/err")" -eq 1 ] && [[ $(cat "$T/err") == "deploy: "$text ]]; fi ||
          fail "$1: stderr ($(cat "$T/err"))"
        same "$rc|$(cat "$T/out")|$(calls docker)|$(paths)|$(kept)|$left" "$n||0|$paths|$kept|made-up-value-4799" "$1: status, stdout, docker calls, names, file, input"
        ! grep -qE 'made-up.(value|url|site)|development|[0-9a-f]{64}|[A-Za-z0-9+/]{43}=' "$T/err" || fail "$1: a value in the line"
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

# pnpm deploy:secrets init and list each run ./deploy secrets init or list once, with what follows, over ssh on the
# destination and with local in the staged target, where the file appears with mode 600, list prints the seven keys of
# init, and no value is outside the deployment directory.
test_deploy_secrets_runs_init_and_list_once_over_ssh_and_with_local() {
  local sub
  same "$(sed -n 's/^ *"deploy:secrets": "\(.*\)",*$/\1/p' "$REPO/package.json")" "bash scripts/deploy/secrets.sh" "deploy:secrets"
  recording_bundle && target DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET"
  for sub in list init; do
    rm -f "$CALLS"/ssh.* && run bash "$SECRETS_SH" $sub
    same "$rc|$(cat "$T/out" "$T/err")|$(calls ssh)|$(sed -n 2p "$CALLS/ssh.1.args")|$(cat "$T/record.args")" \
      "7|$(printf '%s\n' recorded-out recorded-err)|1|ops@acceptance.example|$(printf '%s\n' "$TARGET/bundle" secrets $sub)" "$sub over ssh"
  done
  run bash "$SECRETS_SH" init made-up-4781
  same "$rc|$(calls ssh)|$(cat "$T/record.args")" "7|2|$(printf '%s\n' "$TARGET/bundle" secrets init made-up-4781)" "over ssh, an argument"
  fixture && rm "$TARGET/secrets.env" "$T/record.args" "$CALLS"/ssh.* && target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET" &&
    run bash "$SECRETS_SH" init
  same "$rc|$(cat "$T/out" "$T/err")|$(kept | sed 1q)|$(calls ssh)" "0||-rw-------|0" "with local"
  run bash "$SECRETS_SH" list
  same "$rc|$(cat "$T/err")|$(cat "$T/out")|$(calls ssh)" "0||$(printf '%s\n' "${SEVEN[@]}")|0" "list with local"
  outside "with local"
}

# Every other subcommand, set among them until the wrapper sends a value on standard input, or none, is refused by the
# wrapper with one fixed line before it reads the target, with the ssh target and with none: no ssh call, no bundle
# command, no argument echoed, a non-zero status whether stderr is open, closed or a broken pipe.
test_deploy_secrets_refuses_every_subcommand_but_init_and_list_before_it_reads_the_target() {
  local conf args close
  recording_bundle
  for conf in DEPLOY_SSH=ops@acceptance.example ""; do
    rm -rf deploy && { [ -z "$conf" ] || target "$conf" "DEPLOY_DIR=$TARGET"; }
    for args in "" set "set OPENAI_API_KEY made-up-value-4782" "set AI_MODEL made-up-model" made-up-4783 "--from-env MADE_UP_4784 init"; do
      for close in "" closed broken; do
        run_err "$close" bash "$SECRETS_SH" $args
        same "$([ "$rc" -ne 0 ] && echo refused)|$(cat "$T/out" "$T/err")|$(calls ssh)|$([ ! -e "$T/record.args" ] || echo ran)" \
          "refused|$([ -n "$close" ] || echo "pnpm deploy:secrets takes the subcommand init or list")|0|" "${conf:-no target}, [$args], stderr ${close:-open}"
      done
    done
  done
}
