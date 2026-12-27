# scripts/deploy/up.test.sh: the eleven steps of up (D7). The target lives outside git.
UP_TAG=0123456789ab
UP_ENV=(OPENAI_API_KEY=made-up-shell-4711 DATABASE_URL=made-up-shell-4712 SITE_ADDRESS=made-up.example
  AI_PROVIDER=mock APP_TAG=aaaaaaaaaaaa TAG=aaaaaaaaaaaa LISTEN=loopback:1234 ADMIN_USERNAME=made-up-shell-admin
  MIGRATION_DATABASE_URL=made-up-shell-migration APP_DB_PASSWORD=made-up-shell-password NODE_ENV=development
  DOCKER_HOST=unix:///made-up/docker.sock DOCKER_CONTEXT=example)
UP_END='deploy: health: ok'

up_setting() { secrets sh set "$@" && same "$rc" 0 "preparing $1"; }

up_fixture() {
  fresh A
  rm "$TARGET/secrets.env" && secrets sh init && same "$rc" 0 "initialising up"
  up_setting SITE_ADDRESS localhost
  compose_with_pins >"$TARGET/bundle/compose.yaml" && cp "$REPO/deploy/compose.http.yaml" "$TARGET/bundle/" &&
    cp "$TARGET"/bundle/compose*.yaml "$TARGET/" || fail "no Compose files"
  tool_recorder args && record_tools && db_fixture && parser_fixture
}

# Require a private synthetic input and a separate project, even when the deployment has secrets.
# Return the values out of order, with the non-sample keys printed by the local Compose plugin.
parser_fixture() {
  cat >"$CALLS/parser.reply" <<'STUB'
#!/bin/sh
set -eu
cd "$HOME/.."
dir=${3%/compose.yaml}
case "$dir" in "$PWD/deploy target"/.parser.??????) ;; *) exit 2 ;; esac
printf '%s\n' "$dir" >parser-dir
[ "$(ls -ld "$dir" | cut -c 1-10)" = drwx------ ]
grep -qx 'name: parser-check' "$dir/compose.yaml"
[ "$1 $2" = 'compose -f' ] && [ "$3" = "$dir/compose.yaml" ] || exit 2
shift 3
if [ "$HTTPS_PUBLISH" = 443 ]; then
  [ "$1" = -f ] && [ "$2" = "$dir/compose.http.yaml" ] && [ -f "$2" ] || exit 2
  shift 2
fi
[ "$#" = 4 ] && [ "$1" = --env-file ] && [ "$2" = "$dir/sample" ] && [ "$3 $4" = 'config --environment' ] || exit 2
printf "SITE_ADDRESS='localhost'\nLISTEN='loopback:8443'\nAI_MODEL='  \\044SITE_ADDRESS # = : \" 文 \\001\\200  '\n" | cmp -s - "$2"
printf 'made-up-%s\n' value-927 >&2
echo 'COMPOSE_PROJECT_NAME=parser-check'
echo 'DOCKER_CLI_PLUGIN_ORIGINAL_CLI_COMMAND=docker'
echo 'DOCKER_CLI_PLUGIN_SOCKET=/tmp/synthetic'
printf 'PATH=%s\nHOME=%s\nHTTPS_PUBLISH=%s\n' "$PATH" "$HOME" "$HTTPS_PUBLISH"
scenario=$(cat parser-mode)
if [ -e desktop ]; then printf 'GODEBUG=made-up-%s=1,other=0\n' value-996; fi
case $scenario in
  unsupported) exit 2 ;;
  cut) echo 'AI_MODEL=  $SITE_ADDRESS ' ;;
  expanded) printf 'AI_MODEL=  localhost # = : " 文 \001\200  \n' ;;
  changed) printf 'AI_MODEL=  $SITE_ADDRESS # = : " 文 \001\201  \n' ;;
  nul) printf 'AI_MODEL=  $SITE_ADDRESS # = : " 文 \001\200  \000\n' ;;
  *) printf 'AI_MODEL=  $SITE_ADDRESS # = : " 文 \001\200  \n' ;;
esac
[ "$scenario" = missing ] || echo 'LISTEN=loopback:8443'
echo 'SITE_ADDRESS=localhost'
case $scenario in
  extra) printf 'EXTRA=made-up-%s\n' value-928 ;;
  duplicate) echo 'SITE_ADDRESS=localhost' ;;
  duplicate-metadata) echo 'GODEBUG=second' ;;
  similar-metadata) echo 'GODEBUG_EXTRA=unknown' ;;
  failed) exit 1 ;;
esac
STUB
  chmod +x "$CALLS/parser.reply" && echo match >parser-mode
}

# The Docker stub gives the real compiled check the keys of the app service. As in Compose,
# a variable exported by the caller takes precedence over the file. No node on the bundle PATH.
up_container() {
  (cd "$REPO" && run_host sh scripts/deploy/env-check-build.sh "$T/check" && same "$rc" 0 "building the check") || exit 1
  ln -s "$REPO/node_modules" "$T/node_modules" || fail "cannot link dependencies"
  cat >"$CALLS/container.reply" <<'STUB'
#!/bin/sh
set -eu
[ "$1" = compose ] || exit 0
root=${0%/*}/..
compose=$3
while [ "$1" != --env-file ]; do shift; done
file=$2
keys=$(awk '/^  app:/ { app=1; next } /^  [^ ]/ { app=0 }
  app && /^      [A-Z_]+:/ { sub(/:$/, "", $1); print $1 }' "$compose")
for key in $keys; do
  if ! env | grep -q "^$key="; then
    val=$(sed -n "s/^$key='\(.*\)'$/\1/p" "$file")
    export "$key=$val"
  fi
done
[ "${MIGRATION_DATABASE_URL+x}" != x ] && [ -n "$DATABASE_URL" ] || exit 90
[ "$DATABASE_URL" = "$(sed -n "s/^DATABASE_URL='\(.*\)'$/\1/p" "$file")" ] || exit 91
[ "$OPENAI_API_KEY" = "$(sed -n "s/^OPENAI_API_KEY='\(.*\)'$/\1/p" "$file")" ] || exit 92
[ "$AI_PROVIDER" = "$(sed -n "s/^AI_PROVIDER='\(.*\)'$/\1/p" "$file")" ] || exit 93
[ "$NODE_ENV" = production ] || exit 94
: >"$root/checked"
printf "warning from Compose: made-up-%s\n" value-9999 >&2
exec "$root/host/node" "$root/check/scripts/deploy/env-check.js"
STUB
  chmod +x "$CALLS/container.reply" || fail "no Compose stub"
}

# Compare every call and its full environment before checking each step.
up_run() {
  local shell before i ref expected extra=() host port=443 n=$1 tag=$2 v k bootstrap=''
  shift 2
  local base compose migration= exclude=() ending=${ENDING:-} action total=$n probes=0 parser=0
  if [ "$n" -gt 0 ] || [ "${ERROR:-}" = 'Compose parser' ]; then parser=1; total=$((total+1)); fi
  # For closed/broken stderr, run_err passes the test inputs to sh and env
  # before invoking the bundle. No other process may receive them as arguments.
  if [ -n "${CLOSE:-}" ]; then
    bootstrap=$(printf '%s\n' "${UP_ENV[@]}" "${UP_ENV[@]}" | grep -F made-up-shell)
  fi
  if [ -z "${ERROR:-}" ]; then ending=${ENDING:-start listen root health}; fi
  for action in $ending; do
    if [ "$action" = health ]; then probes=$((probes+1)); else total=$((total+1)); fi
  done
  # Only the migration Docker environment holds the URL. Its full inventory is compared below.
  if [[ "${ORDER:-db table migrate role}" == *migrate* && $n -gt 4 ]]; then
    migration=8; [ "$n" -lt 10 ] || migration=11
    exclude=(--exclude="docker.$migration.env")
  fi
  [ -z "$(value LISTEN)" ] && extra=(-f "$TARGET/compose.http.yaml") || port=127.0.0.1:${EXPECTED_PORT:-8443}
  for shell in "${SHELLS[@]}"; do
    rm -f "$CALLS"/{docker,curl}.*.{args,env} "$T/checked" trusted trust-dir reader timers parser-dir
    echo 1000 >clock
    if [ -e warm ]; then touch warming; fi
    before=$(up_state) && : >"$T/order"
    : >"$T/record.args"
    run_err "${CLOSE:-}" "${UP_ENV[@]}" "DEPLOY_DIR=$TARGET" "DEPLOY_REQUIRE_LOOPBACK=${REQUIRE:-0}" "$shell" "$TARGET/bundle/deploy" up "$@"
    if [ -e block ]; then
      [ -s reader ] && ! kill -0 "$(cat reader)" 2>/dev/null || fail "$shell: stalled reader survived"
      [ $(($(date +%s) - $(cat began))) -lt 6 ] || fail "$shell: reader outlived its one-second budget"
    fi
    if [ -f timers ]; then
      while read -r pid; do ! kill -0 "$pid" 2>/dev/null || fail "$shell: orphan timer"; done <timers
    fi
    no_leak
    [ "$(grep -F made-up-shell "$T/record.args")" = "$bootstrap" ] || fail "$shell: shell values in arguments"
    same "$(calls docker)|$(calls curl)" "$total|$probes" "$shell up $*: calls"
    [ "$n" -eq 0 ] || has "$T/record.args" "$HB/awk"
    for k in "${SEVEN[@]:0:5}" OPENAI_API_KEY ANTHROPIC_API_KEY; do
      v=$(value "$k") && [ -n "$v" ] || continue
      ! grep -rqF "${exclude[@]}" -f - "$T/out" "$T/err" "$CALLS" "$T/record.args" <<<"$v" || fail "$shell: $k leaked"
    done
    [ "$before" = "$(up_state)" ] || fail "$shell: up changed the deployment directory"
    [ ! -e unexpected-docker ] || fail 'unexpected Docker operation'
    if [ "$probes" -gt 0 ]; then
      observe_probe localhost "${port##*:}" "$probes" "${LAST_CAP:-5}"
      has inventory "app running mindsprout-app:$tag "
    fi
    host=$(printf '%s\n' "HOME=$T/home" "PATH=$HB" "${UP_ENV[@]: -2}")
    base=$host && compose=$(printf '%s\n' compose -f "$TARGET/compose.yaml" "${extra[@]}" --env-file "$TARGET/secrets.env")
    if [ "$parser" = 1 ]; then
      [ -s parser-dir ] && [ ! -e "$(cat parser-dir)" ] || fail "$shell: parser isolation and cleanup"
      same "$(LC_ALL=C sort "$CALLS/docker.1.env")" "$(printf '%s\n' "$host" "HTTPS_PUBLISH=$port" | LC_ALL=C sort)" "parser environment"
      has "$CALLS/docker.1.args" 'config'
      lacks "$T/err" 'loopback:8443'
      lacks "$T/err" 'AI_MODEL='
      lacks "$T/record.args" 'made-up-value-996'
      lacks "$T/record.args" '$SITE_ADDRESS # = :'
    fi
    i=$parser
    for ref in "mindsprout-app:$tag" "$DB_B" "$PROXY_B" check; do
      [ "$i" -lt "$((n+parser))" ] || break
      i=$((i+1))
      if [ "$ref" = check ]; then
        expected=$(printf '%s\n' compose -f "$TARGET/compose.yaml" "${extra[@]}" --env-file "$TARGET/secrets.env" \
          run --rm --no-deps --pull never -T app node env-check/scripts/deploy/env-check.js)
        host=$(printf '%s\n' "$host" "APP_TAG=$tag" "HTTPS_PUBLISH=$port")
      else expected=$(printf '%s\n' image inspect "$ref"); fi
      same "$(cat "$CALLS/docker.$i.args")" "$expected" "$shell: docker $i"
      same "$(LC_ALL=C sort "$CALLS/docker.$i.env")" "$(LC_ALL=C sort <<<"$host")" "$shell: environment $i"
    done
    [ "$n" -le 4 ] || check_db_calls "$total" "$tag" "$base" "$host" "$compose" || fail "database calls"
    if [ -n "${ERROR:-}" ]; then
      [ "$rc" -ne 0 ] && [ ! -s "$T/out" ] || fail "$shell up $*: expected refusal $ERROR"
      if [ -n "${CLOSE:-}" ]; then [ ! -s "$T/err" ] || fail "$shell: unexpected error output"
      else
        refused "$ERROR"
        case $ERROR in
          'environment check'* | 'image check: '*) [ "$(cat "$T/err")" = "deploy: $ERROR" ] || fail "$shell: expected fields only" ;;
          'Compose parser'*) same "$(cat "$T/err")" 'deploy: Compose parser check failed' "$shell: parser diagnostic" ;;
        esac
      fi
    else
      same "$rc|$(cat "$T/out")|$(cat "$T/err")" "0|$UP_END|${NOTES:-}" "$shell up $*"
    fi
  done
}

test_up_checks_the_installed_compose_parser_for_each_publication_and_tag() {
  up_fixture && up_setting ADMIN_USERNAME operator && up_setting AI_PROVIDER anthropic
  up_run 8 bbbbbbbbbbbb
  touch desktop
  up_run 8 bbbbbbbbbbbb
  up_setting LISTEN loopback:9555
  REQUIRE=1 EXPECTED_PORT=9555 up_run 8 "$UP_TAG" --tag "$UP_TAG"
  rm desktop
  REQUIRE=1 EXPECTED_PORT=9555 up_run 8 "$UP_TAG" --tag "$UP_TAG"
}

parser_refusal() {
  up_fixture && echo "$1" >parser-mode
  ERROR='Compose parser' up_run 0 -
  touch desktop
  ERROR='Compose parser' up_run 0 -
  up_setting LISTEN loopback:8443
  REQUIRE=1 ERROR='Compose parser' up_run 0 - --tag "$UP_TAG"
  rm desktop
  REQUIRE=1 ERROR='Compose parser' up_run 0 - --tag "$UP_TAG"
}

test_up_refuses_compose_hash_truncation() { parser_refusal cut; }
test_up_refuses_compose_dollar_expansion() { parser_refusal expanded; }
test_up_refuses_compose_changed_high_byte() { parser_refusal changed; }
test_up_refuses_compose_nul() { parser_refusal nul; }
test_up_refuses_compose_missing_setting() { parser_refusal missing; }
test_up_refuses_compose_added_setting() { parser_refusal extra; }
test_up_refuses_compose_duplicate_setting() { parser_refusal duplicate; }
test_up_refuses_unsupported_compose_check() { parser_refusal unsupported; }
test_up_refuses_compose_error_after_matching_output() { parser_refusal failed; }

test_up_only_accepts_one_exact_desktop_metadata_key() {
  up_fixture && touch desktop
  local scenario
  for scenario in duplicate-metadata similar-metadata; do
    echo "$scenario" >parser-mode
    ERROR='Compose parser' up_run 0 -
  done
}

test_up_refuses_desktop_metadata_in_the_deployment_file() {
  up_fixture
  printf "GODEBUG='made-up-value-996'\n" >>"$TARGET/secrets.env"
  ERROR='unknown key' up_run 0 -
}

test_up_refuses_compose_check_without_private_staging() {
  up_fixture
  tool mktemp 'echo made-up-value-927 >&2; exit 1'
  ERROR='Compose parser check' up_run 0 -
}

test_up_checks_the_manifest_tag_and_the_app_environment_before_touching_the_stack() {
  up_fixture && up_container
  ! git -C "$TARGET/bundle" rev-parse --git-dir >/dev/null 2>&1 || fail "target inside git"
  NOTES=$'deploy: ADMIN_USERNAME is absent; no administrator is designated\ndeploy: AI_PROVIDER is absent; AI 未配置' up_run 8 bbbbbbbbbbbb
  [ -e "$T/checked" ] || fail "no app check"
  up_setting ADMIN_USERNAME operator
  up_setting OPENAI_API_KEY <<<made-up-value-4711
  up_setting LISTEN loopback:8443
  REQUIRE=1 NOTES='deploy: AI_PROVIDER is absent; AI 未配置' up_run 8 "$UP_TAG" --tag "$UP_TAG"
  [ -e "$T/checked" ] || fail "no override check"
  up_setting AI_PROVIDER openai-compatible
  up_setting OPENAI_BASE_URL https://model.example/v1
  up_setting AI_MODEL made-up-model
  up_run 8 bbbbbbbbbbbb
}

test_up_refuses_each_missing_required_key_before_docker() {
  local key
  up_fixture && cp "$TARGET/secrets.env" "$T/all"
  for key in "${SEVEN[@]}" SITE_ADDRESS; do
    grep -v "^$key=" "$T/all" >"$TARGET/secrets.env"
    ERROR=$key up_run 0 -
  done
}

test_up_refuses_a_missing_loopback_or_malformed_listen_before_docker() {
  up_fixture
  REQUIRE=1 ERROR=LISTEN up_run 0 -
  printf "LISTEN='loopback:1023'\n" >>"$TARGET/secrets.env"
  ERROR=LISTEN up_run 0 -
  REQUIRE=1 ERROR=LISTEN up_run 0 -
}

test_up_refuses_a_bad_file_before_docker_even_if_stderr_is_broken() {
  local mode
  up_fixture
  for mode in closed broken; do CLOSE=$mode up_run 8 bbbbbbbbbbbb; done
  up_setting ADMIN_USERNAME operator
  up_setting AI_PROVIDER anthropic
  for mode in closed broken; do CLOSE=$mode up_run 8 bbbbbbbbbbbb; done
  printf "export LISTEN='loopback:8443'\n" >>"$TARGET/secrets.env"
  for mode in "" closed broken; do CLOSE=$mode ERROR='line 11' up_run 0 -; done
  mv "$TARGET/secrets.env" "$T/other" && ln -s "$T/other" "$TARGET/secrets.env"
  ERROR=symlink up_run 0 -
}

test_up_rejects_stale_or_missing_compose_files_before_docker() {
  local f
  up_fixture
  for f in compose.yaml compose.http.yaml; do
    printf '# stale\n' >>"$TARGET/$f"
    ERROR=$f up_run 0 -
    rm "$TARGET/$f"
    ERROR=$f up_run 0 - --tag "$UP_TAG"
    ln -s "$TARGET/bundle/$f" "$TARGET/$f" && ERROR=$f up_run 0 -
    rm "$TARGET/$f" && cp "$TARGET/bundle/$f" "$TARGET/$f"
  done
}

test_up_rejects_images_inconsistent_with_the_bundle_even_for_an_earlier_tag() {
  up_fixture
  (cd "$TARGET/bundle" && edit PROXY_IMAGE "PROXY_IMAGE=mindsprout-caddy:sha256-$PG_DIGEST")
  ERROR=PROXY_IMAGE up_run 0 - --tag "$UP_TAG"
  (cd "$TARGET/bundle" && edit PROXY_IMAGE "PROXY_IMAGE=$PROXY_B" && edit DB_IMAGE)
  ERROR=DB_IMAGE up_run 0 -
  (cd "$TARGET/bundle" && edit DB_IMAGE "DB_IMAGE=$DB_B")
  sed 's/mindsprout-app:.*/mindsprout-app:aaaaaaaaaaaa/' "$TARGET/compose.yaml" >"$TARGET/bundle/compose.yaml"
  cp "$TARGET/bundle/compose.yaml" "$TARGET/compose.yaml"
  ERROR='image check: the app image must use APP_TAG' up_run 0 -
  ERROR='image check: the app image must use APP_TAG' up_run 0 - --tag "$UP_TAG"
}

test_up_refuses_multiple_stack_documents_even_on_rollback() {
  local service
  up_fixture
  for service in db proxy; do
    decoy_pin "$service" document >"$TARGET/bundle/compose.yaml" &&
      cp "$TARGET/bundle/compose.yaml" "$TARGET/" || fail 'no decoy'
    ERROR='image check: deploy/compose.yaml contains multiple documents' up_run 0 -
    ERROR='image check: deploy/compose.yaml contains multiple documents' up_run 0 - --tag "$UP_TAG"
  done
}

test_up_refuses_keys_outside_the_stack_and_bad_site_addresses_before_docker() {
  up_fixture
  sed 's/localhost/https:\/\/model.example/' "$TARGET/secrets.env" >"$T/site" && mv "$T/site" "$TARGET/secrets.env"
  ERROR=SITE_ADDRESS up_run 0 -
  up_setting SITE_ADDRESS localhost
  printf "COMPOSE_PROJECT_NAME='made-up-value-other'\n" >>"$TARGET/secrets.env"
  ERROR='unknown key' up_run 0 -
}

test_up_refuses_invalid_arguments_or_manifest_before_docker() {
  local arg
  up_fixture
  for arg in x --tag '--tag bad' '--tag 0123456789AB' '--tag 0123456789abc' '--tag 0123456789ab extra'; do
    ERROR=tag up_run 0 - $arg
  done
  (cd "$TARGET/bundle" && edit TAG TAG=bbbbbbbbbbbb TAG="$UP_TAG")
  ERROR=TAG up_run 0 -
  (cd "$TARGET/bundle" && edit TAG TAG=aaaaaaaaaaaa)
  ERROR=APP_IMAGE up_run 0 -
  (cd "$TARGET/bundle" && edit TAG TAG=bbbbbbbbbbbb && edit DB_IMAGE DB_IMAGE=-bad)
  ERROR=DB_IMAGE up_run 0 -
}

test_up_stops_on_each_missing_image_and_never_pulls() {
  up_fixture && up_setting ADMIN_USERNAME operator && up_setting AI_PROVIDER anthropic
  daemon "mindsprout-app:$UP_TAG" && ERROR=$UP_TAG up_run 1 "$UP_TAG" --tag "$UP_TAG"
  daemon "$DB_B" && ERROR=$DB_B up_run 2 bbbbbbbbbbbb
  daemon "$PROXY_B" && ERROR=$PROXY_B up_run 3 bbbbbbbbbbbb
}

test_up_reports_invalid_fields_without_values_and_keeps_the_running_tag() {
  local key=PROVIDER_KEY_ENCRYPTION_SECRET
  up_fixture && up_container
  up_setting ADMIN_USERNAME operator
  up_setting OPENAI_API_KEY <<<made-up-value-4711
  up_setting AI_PROVIDER openai-compatible
  ERROR='environment check: OPENAI_BASE_URL AI_MODEL' up_run 4 bbbbbbbbbbbb
  up_setting AI_MODEL made-up-model
  up_setting OPENAI_BASE_URL made-up-not-a-url
  ERROR='environment check: OPENAI_BASE_URL' up_run 4 bbbbbbbbbbbb
  up_setting OPENAI_BASE_URL https://model.example/v1
  sed "s/^$key=.*/$key='made-up-value-7710'/" "$TARGET/secrets.env" >"$T/bad" && mv "$T/bad" "$TARGET/secrets.env"
  ERROR="environment check: $key" up_run 4 bbbbbbbbbbbb
}

test_up_stops_on_a_crashed_environment_check_without_repeating_diagnostics() {
  up_fixture
  up_setting ADMIN_USERNAME operator
  up_setting AI_PROVIDER anthropic
  printf '%s\n' '#!/bin/sh' '[ "$1" = compose ] || exit 0' 'echo "invalid environment: PRIVATE_VALUE" >&2' \
    'printf "stack: made-up-%s\n" value-4711; exit 127' >"$CALLS/docker.reply"
  ERROR='environment check failed' up_run 4 bbbbbbbbbbbb
  lacks "$T/err" PRIVATE_VALUE
}

test_deploy_up_preserves_success_when_the_optional_notices_cannot_be_written() {
  local mode
  up_fixture && target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET"
  for mode in closed broken; do
    run_err "$mode" bash "$WRAPPER" up
    same "$rc|$(cat "$T/out" "$T/err")|$(calls ssh)" "0|$UP_END|0" "local wrapper, stderr $mode"
  done
}

test_deploy_up_runs_once_at_the_target_and_passes_the_tag_and_loopback_requirement() {
  local args mode
  same "$(sed -n 's/^ *"deploy:up": "\(.*\)",*$/\1/p' "$REPO/package.json")" "bash scripts/deploy/wrapper.sh up" "deploy:up"
  grep -qF 'pnpm deploy:up' "$REPO/AGENTS.md" || fail "no deploy:up row"
  recording_bundle
  for mode in ssh local; do
    target "DEPLOY_TRANSPORT=$mode" DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET"
    for args in '' "--tag $UP_TAG"; do
      rm -f "$CALLS"/ssh.* "$T"/record.*
      run bash "$WRAPPER" up $args
      same "$rc|$(cat "$T/out")|$(cat "$T/err")" "7|recorded-out|recorded-err" "$mode: up"
      same "$(cat "$T/record.args")" "$(printf '%s\n' "$TARGET/bundle" up $args)" "$mode: arguments"
      if [ "$mode" = ssh ]; then
        same "$(calls ssh)|$(sed -n 2p "$CALLS/ssh.1.args")" "1|ops@acceptance.example" "ssh calls and destination"
        has "$T/record.env" DEPLOY_REQUIRE_LOOPBACK=1
      else same "$(calls ssh)" 0 "local" && lacks "$T/record.env" DEPLOY_REQUIRE_LOOPBACK; fi
    done
  done
}

finish_fixture() {
  up_fixture && up_setting LISTEN loopback:8443 && up_setting ADMIN_USERNAME operator &&
    up_setting AI_PROVIDER anthropic && up_setting ANTHROPIC_API_KEY <<<made-up-value-7721
}

test_up_stops_after_a_failed_start_without_leaking_docker_output() {
  finish_fixture && touch start-failed
  ERROR='start' ENDING=start up_run 8 bbbbbbbbbbbb
}

bad_publication() {
  finish_fixture
  printf '%s\n' 'abc app running mindsprout-app:bbbbbbbbbbbb 3000/tcp' "def db running postgres ${DB_PORT:-5432/tcp}" \
    "c01 proxy running caddy $1" >reply
  if [ -n "${2:-}" ]; then echo "$2" >>reply; fi
  ERROR="${3:-listen}" ENDING='start listen stop' up_run 8 bbbbbbbbbbbb
}

test_up_stops_proxy_for_an_external_listener() { bad_publication "0.0.0"'.0:8443->443/tcp'; }
test_up_stops_proxy_for_a_published_database_port() {
  DB_PORT='[::]:5432->5432/tcp' bad_publication '127.0.0.1:8443->443/tcp'
}
test_up_stops_proxy_for_an_extra_ipv6_port() { bad_publication '127.0.0.1:8443->443/tcp, [::]:80->80/tcp'; }
test_up_stops_proxy_for_another_project_container_on_all_interfaces() {
  bad_publication '127.0.0.1:8443->443/tcp' 'd01 other running service [::]:9080->80/tcp'
}
test_up_stops_proxy_if_the_project_has_no_reported_containers() {
  finish_fixture && : >reply
  ERROR=listen ENDING='start listen stop' up_run 8 bbbbbbbbbbbb
}
test_up_never_reports_a_previous_app_as_the_requested_deployment() {
  finish_fixture
  printf '%s\n' 'abc app running mindsprout-app:aaaaaaaaaaaa' 'def db running postgres' \
    'c01 proxy running caddy 127.0.0.1:8443->443/tcp' >reply
  ERROR=listen ENDING='start listen stop' up_run 8 bbbbbbbbbbbb
}
test_up_stops_proxy_if_no_port_is_published() { bad_publication '443/tcp'; }
test_up_stops_proxy_for_the_wrong_host_port() { bad_publication '127.0.0.1:8444->443/tcp'; }
test_up_stops_proxy_for_the_wrong_container_port() { bad_publication '127.0.0.1:8443->80/tcp'; }
test_up_stops_proxy_for_ambiguous_proxies() {
  bad_publication '127.0.0.1:8443->443/tcp' 'd01 proxy running caddy 443/tcp'
}
test_up_stops_proxy_when_the_inventory_is_unavailable() {
  touch inspect-failed && bad_publication '127.0.0.1:8443->443/tcp'
}
test_up_reports_a_failed_stop_with_the_listen_failure() {
  touch stop-failed && bad_publication '[::]:8443->443/tcp' '' 'listen check: cannot stop proxy'
}

health_timeout() {
  ERROR='health check' ENDING='start listen root health root health' LAST_CAP=3 up_run 8 bbbbbbbbbbbb
  same "$(cat clock)" 1120 "waited 120 seconds"
}
test_up_health_timeout_leaves_the_stack_and_never_replays_database_steps() {
  finish_fixture && echo made-up-value-7722 >answer
  health_timeout
}
test_up_untrusted_tls_never_accepts_an_ok_body() {
  finish_fixture && touch tls-failure
  health_timeout
}
test_up_never_skips_verification_when_the_root_is_unreadable() {
  finish_fixture && touch unreadable
  ERROR='health check' ENDING='start listen root root' up_run 8 bbbbbbbbbbbb
  same "$(cat clock)" 1120 "waited for root"
}
test_up_accepts_a_healthy_retry_before_the_deadline() {
  finish_fixture && touch warm
  ENDING='start listen root health root health' LAST_CAP=3 up_run 8 bbbbbbbbbbbb
  same "$(cat clock)" 1117 "stopped on success"
}
test_up_charges_the_root_read_to_the_health_deadline() {
  finish_fixture && touch slow-root
  ERROR='health check' ENDING='start listen root' up_run 8 bbbbbbbbbbbb
}
test_up_stops_and_reaps_a_blocked_root_reader_at_the_deadline() {
  finish_fixture && touch block
  ERROR='health check' ENDING='start listen root' up_run 8 bbbbbbbbbbbb
}
test_up_refuses_a_healthy_response_after_the_deadline() {
  finish_fixture && touch late
  ERROR='health check' ENDING='start listen root health' up_run 8 bbbbbbbbbbbb
}

test_up_replaces_A_with_B_goes_back_and_applies_changed_settings_at_the_selected_tag() {
  local shell all=("${SHELLS[@]}") SHELLS=() tag
  finish_fixture
  for shell in "${all[@]}"; do
    SHELLS=("$shell")
    up_setting LOG_LEVEL info
    printf '%s\n' "abc app running mindsprout-app:$UP_TAG" 'def db running postgres' \
      'c01 proxy running caddy 127.0.0.1:8443->443/tcp' >inventory
    OSHELL=$shell observe status && same "$rc" 0 'starting tag' && has "$T/out" "tag: $UP_TAG"
    for tag in bbbbbbbbbbbb "$UP_TAG" "$UP_TAG"; do
      echo known >mode && echo "$tag" >"$T/tag"
      if [ "$tag" = bbbbbbbbbbbb ]; then set --; else set -- --tag "$tag"; fi
      CHANGES=dump ORDER='db table rows image dump migrate role' up_run 11 "$tag" "$@"
      rm "$TARGET/backups/20261212T093000Z-$tag.dump" || fail "missing dump"
      OSHELL=$shell observe status && same "$rc" 0 'healthy stack'
      has "$T/out" "tag: $tag" && has "$T/out" 'health: ok' && observe_probe localhost 8443
      if [ "$tag" = "$UP_TAG" ] && [ "$(value LOG_LEVEL)" = info ]; then
        up_setting LOG_LEVEL warn
        has applied "LOG_LEVEL='info'"
      fi
    done
    has applied "LOG_LEVEL='warn'"
  done
}
