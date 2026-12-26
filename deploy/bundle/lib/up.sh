# deploy/bundle/lib/up.sh: the eleven deployment steps (design D7).
# shellcheck shell=sh

# Check presence by name, never from the caller's environment. Reject unknown names
# before Compose can interpret one as a project or file override.
up_keys() (
  keys=$(deploy_secrets_list) || exit 2
  names=
  for key in $keys; do
    listed "$key" "$INIT_KEYS $PLAIN_KEYS $API_KEYS" || refuse 2 "an unknown key is in the secrets file"
    names="$names $key"
  done
  for key in $INIT_KEYS SITE_ADDRESS; do
    listed "$key" "$names" || refuse 1 "key check: $key is missing"
  done
  site=$(deploy_setting SITE_ADDRESS) || exit 2
  site_address "$site" || refuse 2 "key check: invalid SITE_ADDRESS"
  listen=$(deploy_setting LISTEN) || exit 2
  if [ -n "$listen" ]; then
    loopback_listen "$listen" || refuse 2 "key check: invalid LISTEN"
  elif [ "${DEPLOY_REQUIRE_LOOPBACK:-}" = 1 ]; then
    refuse 1 "key check: LISTEN is required for loopback"
  fi
  listed ADMIN_USERNAME "$names" || printf '%s\n' 'deploy: ADMIN_USERNAME is absent; no administrator is designated'
  listed AI_PROVIDER "$names" || printf '%s\n' 'deploy: AI_PROVIDER is absent; AI 未配置'
)

# The two digest tags travel with this bundle even when --tag selects a previous app.
up_images() (
  for f in compose.yaml compose.http.yaml; do
    for path in "$BUNDLE_DIR/$f" "$DEPLOY_DIR/$f"; do
      [ -f "$path" ] && [ ! -L "$path" ] || refuse 1 "image check: $f must be a regular file"
    done
    cmp -s "$BUNDLE_DIR/$f" "$DEPLOY_DIR/$f" || refuse 1 "image check: $f differs from the bundle; run load first"
  done
  stack=$DEPLOY_DIR/compose.yaml
  app=$(compose_image app "$stack" 2>/dev/null) && [ "$app" = 'mindsprout-app:${APP_TAG:-}' ] ||
    refuse 1 "image check: the app image must use APP_TAG"
  set -- "mindsprout-app:$APP_TAG"
  for name in DB_IMAGE PROXY_IMAGE; do
    case $name in DB_IMAGE) image=mindsprout-postgres service=db ;; PROXY_IMAGE) image=mindsprout-caddy service=proxy ;; esac
    ref=$(manifest "$name") && pin=$(pinned "$image" "$service" "$stack" 2>/dev/null) && [ "$ref" = "$pin" ] ||
      refuse 1 "image check: $name is absent or does not match the stack's pin"
    set -- "$@" "$ref"
  done
  for ref; do
    docker_cleared -- image inspect "$ref" >/dev/null 2>&1 || refuse 1 "image check: $ref is not available locally"
  done
)

# Compose may print progress, a crash may print arbitrary text. Only the field names
# of env-check's diagnostic may leave the check. Never forward the raw output.
up_environment() (
  unset output line
  output=$(deploy_compose APP_TAG -- run --rm --no-deps --pull never -T app node env-check/scripts/deploy/env-check.js </dev/null 2>&1) && exit 0
  nl='
'
  while [ -n "$output" ]; do
    line=${output%%"$nl"*} && output=${output#"$line"} && output=${output#"$nl"}
    case $line in 'invalid environment: '*) ;; *) continue ;; esac
    fields=
    for field in ${line#invalid environment: }; do
      listed "$field" "$INIT_KEYS $PLAIN_KEYS $API_KEYS" && fields="$fields $field"
    done
    [ -z "$fields" ] || refuse 1 "environment check:$fields"
  done
  refuse 1 "environment check failed"
)

# Charge both the request and the pause between attempts to the same deadline.
up_wait() (
  began=$(date +%s) || exit 1
  deadline=$((began + 120))
  now=$began
  while [ "$now" -ge "$began" ] && [ "$now" -lt "$deadline" ]; do
    if deployment_health "$site" "$listen" "$proxy_id" "$deadline"; then
      now=$(date +%s) && [ "$now" -le "$deadline" ] && exit 0
      exit 1
    fi
    now=$(date +%s) && [ "$now" -lt "$deadline" ] && sleep 1 || exit 1
    now=$(date +%s) || exit 1
  done
  exit 1
)

up_services() (
  site=$(deploy_setting SITE_ADDRESS) && listen=$(deploy_setting LISTEN) || exit 2
  publication=''
  if [ -n "$listen" ]; then publication=127.0.0.1:${listen#loopback:}; fi
  # Compose recreates services when their image or environment changed.
  deploy_compose APP_TAG -- up -d --pull never app proxy </dev/null >/dev/null 2>&1 ||
    refuse 1 'start step failed: cannot start app and proxy'
  if ! proxy_id=$(started_proxy "$APP_TAG" "$publication"); then
    [ -n "$publication" ] || refuse 1 'start step failed: cannot confirm the running services'
    deploy_compose APP_TAG -- stop proxy </dev/null >/dev/null 2>&1 ||
      refuse 1 'listen check: cannot stop proxy'
    refuse 1 'listen check failed: proxy stopped'
  fi
  up_wait 2>/dev/null || refuse 1 'health check failed: no verified answer within 120 s'
)

deploy_up() (
  set -f
  case $# in
    0) APP_TAG=$(manifest TAG) || refuse 1 "invalid or missing TAG in MANIFEST" ;;
    2) [ "$1" = --tag ] || refuse 2 "usage: up [--tag <tag>]"; APP_TAG=$2 ;;
    *) refuse 2 "usage: up [--tag <tag>]" ;;
  esac
  [ ${#APP_TAG} -eq 12 ] && case $APP_TAG in *[!0123456789abcdef]*) false ;; esac ||
    refuse 2 "up requires a tag of 12 lowercase hexadecimal characters"
  # Keep the first failure to one line, even when optional settings are absent.
  notes=$(up_keys) || exit $?
  if [ $# -eq 0 ]; then
    image=$(manifest APP_IMAGE) && [ "$image" = "mindsprout-app:$APP_TAG" ] || refuse 1 "APP_IMAGE does not match TAG in MANIFEST"
  fi
  up_images
  up_environment
  up_database
  up_services
  [ -z "$notes" ] || diagnostic "$notes"
  printf '%s\n' 'deploy: health: ok'
)
