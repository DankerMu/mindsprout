# scripts/deploy/up.test.sh: the first eight steps of up (D7). The target lives outside git.
UP_TAG=0123456789ab
UP_ENV=(OPENAI_API_KEY=made-up-shell-4711 DATABASE_URL=made-up-shell-4712 SITE_ADDRESS=made-up.example
  AI_PROVIDER=mock APP_TAG=aaaaaaaaaaaa TAG=aaaaaaaaaaaa LISTEN=loopback:1234 ADMIN_USERNAME=made-up-shell-admin
  MIGRATION_DATABASE_URL=made-up-shell-migration APP_DB_PASSWORD=made-up-shell-password NODE_ENV=development
  DOCKER_HOST=unix:///made-up/docker.sock DOCKER_CONTEXT=example)
UP_END='deploy: up stops after step 8 (role login); app and proxy were not started or replaced'

up_setting() { secrets sh set "$@" && same "$rc" 0 "preparing $1"; }

up_fixture() {
  fresh A
  rm "$TARGET/secrets.env" && secrets sh init && same "$rc" 0 "initialising up"
  up_setting SITE_ADDRESS localhost
  compose_with_pins >"$TARGET/bundle/compose.yaml" && cp "$REPO/deploy/compose.http.yaml" "$TARGET/bundle/" &&
    cp "$TARGET"/bundle/compose*.yaml "$TARGET/" || fail "no Compose files"
  tool_recorder args && record_tools && db_fixture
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
  local shell before i ref expected extra=() host port=443 n=$1 tag=$2 v k
  shift 2
  local base compose migration= exclude=()
  # Only the migration Docker environment holds the URL. Its full inventory is compared below.
  if [[ "${ORDER:-db table migrate role}" == *migrate* && $n -gt 4 ]]; then
    migration=7; [ "$n" -lt 10 ] || migration=10
    exclude=(--exclude="docker.$migration.env")
  fi
  [ -z "$(value LISTEN)" ] && extra=(-f "$TARGET/compose.http.yaml") || port=127.0.0.1:8443
  for shell in "${SHELLS[@]}"; do
    rm -f "$CALLS"/docker.*.args "$CALLS"/docker.*.env "$T/checked"
    before=$(up_state) && : >"$T/order"
    : >"$T/record.args"
    run_err "${CLOSE:-}" "${UP_ENV[@]}" "DEPLOY_DIR=$TARGET" "DEPLOY_REQUIRE_LOOPBACK=${REQUIRE:-0}" "$shell" "$TARGET/bundle/deploy" up "$@"
    no_leak
    [ "$n" -eq 0 ] || has "$T/record.args" "$HB/awk"
    for k in "${SEVEN[@]:0:5}" OPENAI_API_KEY; do
      v=$(value "$k") && [ -n "$v" ] || continue
      ! grep -rqF "${exclude[@]}" -f - "$T/out" "$T/err" "$CALLS" "$T/record.args" <<<"$v" || fail "$shell: $k leaked"
    done
    [ "$before" = "$(up_state)" ] || fail "$shell: up changed the deployment directory"
    same "$(calls docker)|$(calls curl)" "$n|0" "$shell up $*: calls"
    host=$(printf '%s\n' "HOME=$T/home" "PATH=$HB" "${UP_ENV[@]: -2}")
    base=$host && compose=$(printf '%s\n' compose -f "$TARGET/compose.yaml" "${extra[@]}" --env-file "$TARGET/secrets.env")
    i=0
    for ref in "mindsprout-app:$tag" "$DB_B" "$PROXY_B" check; do
      [ "$i" -lt "$n" ] || break
      i=$((i+1))
      if [ "$ref" = check ]; then
        expected=$(printf '%s\n' compose -f "$TARGET/compose.yaml" "${extra[@]}" --env-file "$TARGET/secrets.env" \
          run --rm --no-deps --pull never -T app node env-check/scripts/deploy/env-check.js)
        host=$(printf '%s\n' "$host" "APP_TAG=$tag" "HTTPS_PUBLISH=$port")
      else expected=$(printf '%s\n' image inspect "$ref"); fi
      same "$(cat "$CALLS/docker.$i.args")" "$expected" "$shell: docker $i"
      same "$(LC_ALL=C sort "$CALLS/docker.$i.env")" "$(LC_ALL=C sort <<<"$host")" "$shell: environment $i"
    done
    [ "$n" -le 4 ] || check_db_calls "$n" "$tag" "$base" "$host" "$compose" || fail "database calls"
    if [ -n "${ERROR:-}" ]; then
      [ "$rc" -ne 0 ] && [ ! -s "$T/out" ] || fail "$shell up $*: expected refusal $ERROR"
      if [ -n "${CLOSE:-}" ]; then [ ! -s "$T/err" ] || fail "$shell: unexpected error output"
      else
        refused "$ERROR"
        case $ERROR in 'environment check'*) [ "$(cat "$T/err")" = "deploy: $ERROR" ] || fail "$shell: expected fields only" ;; esac
      fi
    else
      same "$rc|$(cat "$T/out")|$(cat "$T/err")" "0|$UP_END|${NOTES:-}" "$shell up $*"
    fi
  done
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
  ERROR=APP_TAG up_run 0 - --tag "$UP_TAG"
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
