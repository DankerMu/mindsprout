# scripts/deploy/bundle.test.sh: the bundle command's skeleton and lib/ (design D6, D7), run staged.
LIB='. ./lib/common.sh && ' # run from the staged bundle/: sh -c "$LIB..." sources its lib/

test_harness_path_has_no_node_pnpm_git_and_stubs_docker_curl_ssh() {
  run sh -c 'for t in node pnpm git; do command -v $t; done; for t in docker curl ssh; do command -v $t; done'
  same "$(cat "$T/out")" "$(printf '%s\n' "$HB/docker" "$HB/curl" "$HB/ssh")" "commands found"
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
