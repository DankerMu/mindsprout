# scripts/deploy/bundle.test.sh: the bundle command's skeleton and lib/ (design D6, D7), run staged.
LIB='. ./lib/common.sh && ' # run from the staged bundle/: sh -c "$LIB..." sources its lib/

test_harness_path_has_no_node_pnpm_git_and_stubs_docker_curl_ssh() {
  run sh -c 'for t in node pnpm git; do command -v $t; done; for t in docker curl ssh; do command -v $t; done'
  same "$(cat "$T/out")" "$(printf '%s\n' "$HB/docker" "$HB/curl" "$HB/ssh")" "commands found"
}

test_harness_gives_forked_commands_a_locale() {
  bash -c '[ -n "${LANG:-}" ]' || fail 'harness started without a fallback locale'
}

test_harness_starts_bash_with_a_default_locale_and_allows_overrides() {
  local probe='printf "%s|%s" "${LANG-}" "${LC_ALL-}"'
  run bash -c "$probe"
  same "$rc|$(cat "$T/out")" '0|C|' 'default locale'
  run LANG=POSIX LC_ALL=C bash -c "$probe"
  same "$rc|$(cat "$T/out")" '0|POSIX|C' 'explicit locales'
}

test_unknown_subcommand_is_refused_with_one_line() {
  run "$TARGET/bundle/deploy" frobnicate && refused frobnicate
  run "$TARGET/bundle/deploy" && refused subcommand
}

test_deployment_directory_defaults_to_opt_mindsprout() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  run sh -c "$LIB"'echo "$DEPLOY_DIR"'
  same "$(cat "$T/out")" /opt/mindsprout "default"
  run "DEPLOY_DIR=$TARGET" sh -c "$LIB"'echo "$DEPLOY_DIR"'
  same "$(cat "$T/out")" "$TARGET" "DEPLOY_DIR"
}

test_settings_listen_and_site_address_are_read_and_no_other_key() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  printf '%s\n' "LISTEN='loopback:8443'" "SITE_ADDRESS='localhost'" "OPENAI_API_KEY='made-up-value-4711'" \
    >"$TARGET/secrets.env"
  for pair in LISTEN=loopback:8443 SITE_ADDRESS=localhost; do
    run "DEPLOY_DIR=$TARGET" sh -c "$LIB"'deploy_setting "$1"' _ "${pair%%=*}"
    same "$rc|$(cat "$T/out")" "0|${pair#*=}" "${pair%%=*}"
  done
  run "DEPLOY_DIR=$TARGET" sh -c "$LIB"'deploy_setting OPENAI_API_KEY'
  refused OPENAI_API_KEY
  lacks "$T/err" made-up-value-4711
  printf '%s\n' "LISTEN='loopback:8443'" >"$TARGET/secrets.env"
  run "DEPLOY_DIR=$TARGET" sh -c "$LIB"'deploy_setting SITE_ADDRESS'
  same "$rc|$(cat "$T/out")" "0|" "an absent key"
  rm "$TARGET/secrets.env"
  run "DEPLOY_DIR=$TARGET" sh -c "$LIB"'deploy_setting LISTEN'
  same "$rc|$(cat "$T/out")" "0|" "an absent secrets file"
}

test_docker_starts_with_the_cleared_environment() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  run OPENAI_API_KEY=made-up-shell-4711 DATABASE_URL=made-up-shell-4712 DOCKER_HOST=unix:///made-up/docker.sock \
    sh -c "$LIB"'APP_TAG=0123456789ab && docker_cleared APP_TAG -- compose version'
  same "$rc" 0 "exit status ($(cat "$T/err"))"
  same "$(sed 's/=.*//' "$CALLS/docker.1.env" | LC_ALL=C sort | tr '\n' ' ')" "APP_TAG DOCKER_HOST HOME PATH " "names"
  for v in APP_TAG=0123456789ab DOCKER_HOST=unix:///made-up/docker.sock "HOME=$T/home" "PATH=$HB"; do
    has "$CALLS/docker.1.env" "$v"
  done
  same "$(cat "$CALLS/docker.1.args")" "$(printf '%s\n' compose version)" "arguments"
  lacks "$CALLS" made-up-shell-4711
  lacks "$CALLS" made-up-shell-4712
  run sh -c "$LIB"'docker_cleared compose version'
  refused docker_cleared
  same "$(calls docker)" 1 "docker calls"
}

test_docker_clears_the_environment_under_a_utf8_locale() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  local loc
  loc=$(locale -a | grep -m 1 -ixE 'c\.utf-?8|en_us\.utf-?8') || fail "no UTF-8 locale"
  run "LC_ALL=$loc" "ODD=made-up-$(printf '\377')" "ODD NAME=made-up" "MULTI=made-up$(printf "\n=")line" OPENAI_API_KEY=made-up-shell-4711 sh -c "$LIB"'docker_cleared -- compose version'
  same "$rc|$(LC_ALL=C sed 's/=.*//' "$CALLS/docker.1.env" | LC_ALL=C sort | tr '\n' ' ')" "0|HOME PATH " "exit status and names"
  lacks "$CALLS" made-up-shell-4711
  # A sed that lists nothing, then one that lists a kept name and fails: only the exit status refuses it.
  for body in 'exit 0' "printf 'PATH\\n'; exit 4"; do
    rm "$HB/sed" && printf '%s\n' '#!/bin/sh' "$body" >"$HB/sed" && chmod +x "$HB/sed"
    run sh -c "$LIB"'docker_cleared -- compose version' && refused environment
  done
  same "$(calls docker)" 1 "docker calls"
}

# canonical [LINE...]: prints a secrets file of design D6's keys but LISTEN, in the one dialect, with
# made-up values that hold $, #, ", =, :, blanks and bytes outside ASCII, then LINE...
canonical() {
  local odd && odd=$(printf '\344\270\255\377')
  printf '%s\n' "POSTGRES_PASSWORD='made-up-0123456789abcdef'" "APP_DB_PASSWORD='made-up-fedcba9876543210'" \
    "DATABASE_URL='postgres://mindsprout_app:made-up-1@localhost:5432/mindsprout'" \
    "MIGRATION_DATABASE_URL='postgres://mindsprout:made-up-2@localhost:5432/mindsprout?a=1&b=\$2#f'" \
    "PROVIDER_KEY_ENCRYPTION_SECRET='made-up/base64+value=='" \
    "NODE_ENV='production'" "LOG_LEVEL='info'" "SITE_ADDRESS='localhost'" "ADMIN_USERNAME='made-up \"admin\" $odd'" \
    "AI_PROVIDER='openai'" "AI_MODEL='made-up-model:latest'" "ANTHROPIC_BASE_URL='https://made-up.example/v1'" \
    "ANTHROPIC_API_KEY='made-up\${KEY}4711'" "OPENAI_BASE_URL='http://localhost:4000/v1'" \
    "OPENAI_API_KEY='made-up\$value#4711 a=b:c'" "AI_CONTEXT_TOKENS='128000'" \
    "OTEL_EXPORTER_OTLP_ENDPOINT='http://localhost:4318'" "$@"
}

# compose_ran SHELL [LC_ALL=LOCALE] FILE...: under SHELL, deploy_compose ran `docker compose -f FILE...
# --env-file <secrets file> config` once, with the cleared environment plus APP_TAG and HTTPS_PUBLISH;
# prints the HTTPS_PUBLISH it was given. A shell's HTTPS_PUBLISH and keys are not used.
compose_ran() {
  local shell=$1 lc=LC_ALL=C f && shift
  case $1 in LC_ALL=*) lc=$1 && shift ;; esac
  rm -f "$CALLS"/docker.*
  run "DEPLOY_DIR=$TARGET" "$lc" HTTPS_PUBLISH=made-up-shell-4712 OPENAI_API_KEY=made-up-shell-4711 \
    "$shell" -c "$LIB"'APP_TAG=0123456789ab && deploy_compose APP_TAG -- config'
  same "$rc|$(calls docker)" "0|1" "$shell: exit status and docker calls ($(cat "$T/err"))"
  same "$(cat "$CALLS/docker.1.args")" "$(printf '%s\n' compose && for f; do printf '%s\n' -f "$TARGET/$f"; done &&
    printf '%s\n' --env-file "$TARGET/secrets.env" config)" "$shell: arguments"
  same "$(sed 's/=.*//' "$CALLS/docker.1.env" | LC_ALL=C sort | tr '\n' ' ')" "APP_TAG HOME HTTPS_PUBLISH PATH " "$shell: names"
  has "$CALLS/docker.1.env" APP_TAG=0123456789ab
  lacks "$CALLS" made-up && lacks "$T/out" made-up && lacks "$T/err" made-up
  sed -n 's/^HTTPS_PUBLISH=//p' "$CALLS/docker.1.env"
}

test_compose_takes_the_address_and_the_files_from_listen_and_names_the_secrets_file() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  local shells=(sh) shell v
  [ ! -x /bin/dash ] || shells+=(/bin/dash)
  for shell in "${shells[@]}"; do
    canonical >"$TARGET/secrets.env"
    same "$(compose_ran "$shell" compose.yaml compose.http.yaml)" 443 "$shell: without LISTEN"
    printf '%s' "$(canonical)" >"$TARGET/secrets.env"
    same "$(compose_ran "$shell" compose.yaml compose.http.yaml)" 443 "$shell: without LISTEN or a final newline"
    printf '%s\n' "SITE_ADDRESS='localhost'" "ADMIN_USERNAME='LISTEN'" >"$TARGET/secrets.env"
    same "$(compose_ran "$shell" compose.yaml compose.http.yaml)" 443 "$shell: LISTEN in a value only"
    : >"$TARGET/secrets.env"
    same "$(compose_ran "$shell" compose.yaml compose.http.yaml)" 443 "$shell: an empty secrets file"
    rm "$TARGET/secrets.env"
    same "$(compose_ran "$shell" compose.yaml compose.http.yaml)" 443 "$shell: no secrets file"
    for v in 8443 1024 65535; do
      canonical "LISTEN='loopback:$v'" >"$TARGET/secrets.env"
      same "$(compose_ran "$shell" compose.yaml)" "127.0.0.1:$v" "$shell: LISTEN=loopback:$v"
    done
    printf '%s' "$(canonical "LISTEN='loopback:8443'")" >"$TARGET/secrets.env"
    same "$(compose_ran "$shell" compose.yaml)" 127.0.0.1:8443 "$shell: LISTEN last, without a final newline"
    for v in LISTEN=loopback:8443 SITE_ADDRESS=localhost; do
      run "DEPLOY_DIR=$TARGET" "$shell" -c "$LIB"'deploy_setting "$1"' _ "${v%%=*}"
      same "$rc|$(cat "$T/out")" "0|${v#*=}" "$shell: ${v%%=*} of the canonical file"
    done
    # secrets set writes no LISTEN of another shape (design D6): none is taken for either mode.
    for v in public loopback:80 loopback:1023 loopback:65536 loopback:08443 loopback:8443x loopback:; do
      printf '%s\n' "LISTEN='$v'" >"$TARGET/secrets.env" && rm -f "$CALLS"/docker.*
      run "DEPLOY_DIR=$TARGET" "$shell" -c "$LIB"'deploy_compose -- config' && refused LISTEN
      same "$(calls docker)" 0 "$shell: docker calls for LISTEN=$v"
    done
    run "DEPLOY_DIR=$TARGET" "$shell" -c "$LIB"'deploy_compose config' && refused deploy_compose
  done
}

# Secrets files outside the one dialect of design D6, as LINE|PRINTF-FORMAT: LINE is the number of the
# line the refusal names. Compose reads several of them otherwise than the commands would: two statements
# from one line, a statement after a carriage return, a backslash escaping the closing quote.
SHAPES=(
  "1|SITE_ADDRESS='localhost'LISTEN='loopback:8443'\n" "1|SITE_ADDRESS='localhost' LISTEN='loopback:8443'\n"
  "1|POSTGRES_PASSWORD='made-up-value-4711'\rSITE_ADDRESS='localhost'\rLISTEN='loopback:8443'\r"
  "1|LISTEN='loopback:8443'\r\nSITE_ADDRESS='localhost'\r\n" "2|SITE_ADDRESS='localhost'\nAI_MODEL='made-up\rloopback'\n"
  "1|AI_MODEL='made-up\000value-4711'\nLISTEN='loopback:8443'\n" "1|LISTEN='loopback:8443'\000x\nSITE_ADDRESS='localhost'\n"
  "1|LISTEN: 'loopback:8443'\n" "1|LISTEN:'loopback:8443'\n" "1|export LISTEN: 'loopback:8443'\n"
  "1|export LISTEN='loopback:8443'\n" "2|LISTEN='loopback:8443'\nexport LISTEN='public'\n"
  "1|  LISTEN='loopback:8443'\n" "1|\tLISTEN='loopback:8443'\n" "1|LISTEN ='loopback:8443'\n"
  "1|listen='loopback:8443'\n" "1|\"LISTEN\"='loopback:8443'\n" "1|\357\273\277LISTEN='loopback:8443'\n"
  "1|\302\240LISTEN='loopback:8443'\n" "1|\377LISTEN='loopback:8443'\n"
  "1|LISTEN=loopback:8443\n" "1|LISTEN=\"loopback:8443\"\n" "1|LISTEN=''\n" "1|AI_MODEL='made-up's-4711'\n"
  "1|OPENAI_API_KEY='made-up-value-4711\\\\'\nLISTEN='loopback:8443'\n" "1|AI_MODEL='made-up\\\\value-4711'\n"
  "1|# LISTEN='loopback:8443'\nSITE_ADDRESS='localhost'\n" "2|SITE_ADDRESS='localhost'\n\nLISTEN='loopback:8443'\n"
  "2|SITE_ADDRESS='localhost'\n \t\nLISTEN='loopback:8443'\n" "1|LISTEN='loopback:8443' \n"
  "1|LISTEN='loopback:8443' # made-up-value-4711\n"
  "2|LISTEN='loopback:8443'\nLISTEN='loopback:8443'\n" "3|LISTEN='loopback:8443'\nAI_MODEL='x'\nLISTEN='loopback:9443'\n"
  "2|OPENAI_API_KEY='made-up-value-4711'\nOPENAI_API_KEY='made-up-value-4712'\n"
  "2|SITE_ADDRESS='localhost'\nLISTEN=loopback:8443"
  "3|SITE_ADDRESS='localhost'\nNODE_ENV='production'\n# made-up-value-4711\nLISTEN='loopback:8443'\n"
  "5|SITE_ADDRESS='localhost'\nNODE_ENV='production'\nLOG_LEVEL='info'\nAI_MODEL='x'\nLISTEN: 'loopback:8443'\n"
)

# A file outside the dialect is refused whole, by deploy_compose and both settings, with exit status 2,
# nothing on stdout and one line naming the line's number and nothing of the file; docker is not called.
test_a_secrets_file_outside_the_dialect_is_refused_naming_only_a_line_number() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  local shells=(sh) shell row cmd
  [ ! -x /bin/dash ] || shells+=(/bin/dash)
  for shell in "${shells[@]}"; do
    for row in "${SHAPES[@]}"; do
      printf "${row#*|}" >"$TARGET/secrets.env" && rm -f "$CALLS"/docker.*
      for cmd in 'deploy_compose -- config' 'deploy_setting LISTEN' 'deploy_setting SITE_ADDRESS'; do
        run "DEPLOY_DIR=$TARGET" "$shell" -c "$LIB$cmd"
        file_refused "$shell: ${row#*|}: $cmd" "deploy: line ${row%%|*} of the secrets file "
      done
      same "$(calls docker)" 0 "$shell: ${row#*|}: docker calls"
    done
  done
}

# file_refused LABEL TEXT: the last run exited 2 with nothing on stdout and one line on stderr that starts
# with TEXT and holds nothing of the secrets file.
file_refused() {
  local w
  same "$rc|$(wc -c <"$T/out" | tr -d ' ')|$(wc -l <"$T/err" | tr -d ' ')" "2|0|1" \
    "$1: exit status, bytes on stdout, lines on stderr ($(cat "$T/err"))"
  grep -q "^$2" "$T/err" || fail "$1: $(cat "$T/err")"
  for w in LISTEN SITE_ADDRESS loopback localhost made-up; do
    ! grep -qF -- "$w" "$T/err" || fail "$1: the refusal prints [$w]"
  done
}

reject_file_at_every_reader() (
  cd "$TARGET/bundle" || fail "no staged bundle"
  local shell cmd
  for shell in "${SHELLS[@]}"; do
    for cmd in 'deploy_compose -- config' 'deploy_setting LISTEN' 'deploy_setting SITE_ADDRESS'; do
      run "DEPLOY_DIR=$TARGET" "$shell" -c "$LIB$cmd"
      file_refused "$shell: $cmd" "deploy: $1$"
    done
    same "$(calls docker)" 0 "$shell: docker calls"
  done
)

test_secrets_cannot_override_the_compose_project() {
  canonical "LISTEN='loopback:8443'" "COMPOSE_PROJECT_NAME='made-up-other'" >"$TARGET/secrets.env"
  reject_file_at_every_reader 'line 19 of the secrets file has an unknown key'
}

test_unknown_deployment_key_is_refused_by_line_number_only() {
  printf '%s\n' "SITE_ADDRESS='localhost'" "LOG_LEVEL='info'" "AI_MODE='made-up-value'" >"$TARGET/secrets.env"
  reject_file_at_every_reader 'line 3 of the secrets file has an unknown key'
}

test_duplicate_deployment_key_names_the_original_line() {
  printf '%s\n' "SITE_ADDRESS='localhost'" "LISTEN='loopback:8443'" "NODE_ENV='production'" "LISTEN='loopback:9443'" >"$TARGET/secrets.env"
  reject_file_at_every_reader 'line 4 of the secrets file repeats the key of line 2'
}

test_a_directory_is_not_a_secrets_file() {
  mkdir "$TARGET/secrets.env" && reject_file_at_every_reader 'cannot read the secrets file'
}

test_an_unreadable_secrets_file_is_refused_without_echoing_its_path() {
  # Root can still read mode 000. Only an unprivileged user exercises this refusal.
  [ "$EUID" -ne 0 ] || return 0
  canonical >"$TARGET/secrets.env" && chmod 000 "$TARGET/secrets.env" &&
    reject_file_at_every_reader 'cannot read the secrets file'
}

check_tool_failure() {
  canonical "LISTEN='loopback:8443'" >"$TARGET/secrets.env"
  tool "$@" 'echo made-up >&2; exit 4'
  reject_file_at_every_reader 'cannot check the secrets file'
}

# Even a tool that fails after producing a valid stream must not blame a line in that stream.
test_secrets_check_refuses_failed_tr() { check_tool_failure tr; }
test_secrets_check_refuses_failed_tr_after_output() { check_tool_failure tr cat; }
test_secrets_check_refuses_failed_awk() { check_tool_failure awk; }

# Read as bytes under a UTF-8 locale: a byte that is not UTF-8 in a value is accepted, and one in LISTEN
# is the LISTEN of another shape, never the absent LISTEN of the public mode.
test_compose_reads_the_secrets_file_as_bytes_under_a_utf8_locale() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  local loc shells=(sh) shell && loc=$(locale -a | grep -m 1 -ixE 'c\.utf-?8|en_us\.utf-?8') || fail "no UTF-8 locale"
  [ ! -x /bin/dash ] || shells+=(/bin/dash)
  for shell in "${shells[@]}"; do
    canonical "LISTEN='loopback:8443'" >"$TARGET/secrets.env"
    same "$(compose_ran "$shell" "LC_ALL=$loc" compose.yaml)" 127.0.0.1:8443 "$shell: a byte that is not UTF-8 in a value"
    printf '%s\n' "LISTEN='loopback:8443$(printf '\377')'" >"$TARGET/secrets.env" && rm -f "$CALLS"/docker.*
    run "DEPLOY_DIR=$TARGET" "LC_ALL=$loc" "$shell" -c "$LIB"'deploy_compose -- config' && refused "LISTEN is not"
    same "$(calls docker)" 0 "$shell: docker calls for a byte that is not UTF-8 in LISTEN"
  done
}

# Each refusal of the bundle command, with stderr closed or a broken pipe, under each shell, ends the command
# there: status 2, nothing on stdout, no docker call, and no made-up value of the secrets file or the caller's
# environment in the output or a docker call. Rows are SETUP|COMMAND, run in bundle/ from the canonical file;
# COMMAND is ./deploy with its arguments or a function of lib/.
test_each_refusal_of_the_bundle_command_ends_it_when_stderr_cannot_be_written() {
  cd "$TARGET/bundle" || fail "no staged bundle"
  local shells=(sh) shell how row v cmd null='rm ../secrets.env && ln -s /dev/null ../secrets.env'
  local rows=("|./deploy frobnicate" "|./deploy" "$null|deploy_compose -- up -d" "$null|deploy_setting LISTEN"
    "echo LISTEN=loopback:8443 >>../secrets.env|deploy_setting LISTEN" "|deploy_setting OPENAI_API_KEY"
    "|docker_cleared compose version" "tool sed 'exit 1'|docker_cleared -- compose version" "|deploy_compose config")
  for v in public loopback:80 loopback:1023 loopback:65536 loopback:08443 loopback:8443x loopback:; do
    rows+=("canonical \"LISTEN='$v'\" >../secrets.env|deploy_compose -- config")
  done
  [ ! -x /bin/dash ] || shells+=(/bin/dash)
  for shell in "${shells[@]}"; do
    for how in closed broken; do
      for row in "${rows[@]}"; do
        rm -f "$TARGET/secrets.env" "$CALLS"/docker.* && ln -sf "$(command -v sed)" "$HB/sed" &&
          canonical "LISTEN='loopback:8443'" >"$TARGET/secrets.env" && eval "${row%%|*}" || fail "no fixture: $row"
        cmd=${row#*|} && case $cmd in ./deploy*) set -- $cmd ;; *) set -- -c "$LIB$cmd" ;; esac
        run_err "$how" "DEPLOY_DIR=$TARGET" OPENAI_API_KEY=made-up-shell-4751 "$shell" "$@"
        same "$rc|$(wc -c <"$T/out" | tr -d ' ')|$(calls docker)" "2|0|0" \
          "$shell, stderr $how, $row: status, bytes on stdout, docker calls ($(cat "$CALLS"/docker.* 2>/dev/null | tr '\n' ' '))"
        lacks "$T/out" made-up && lacks "$T/err" made-up && lacks "$CALLS" made-up
      done
    done
  done
}
