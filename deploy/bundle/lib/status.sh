# deploy/bundle/lib/status.sh: read-only status and Caddy root (D4, D7).
# shellcheck shell=sh

# One snapshot of this project, independent of a new MANIFEST or edited compose files.
# Only service state, the app tag and published host addresses may enter the report.
deployment_snapshot() {
  set -f
  app=absent db=absent proxy=absent proxy_id='' addresses='' tag=unknown
  scope=${1:-report} expected=${2:-}
  format='{{.ID}} {{.Label "com.docker.compose.service"}} {{.State}} {{.Image}} {{.Ports}}'
  # At launch inspect every active project container, even one-offs and orphans.
  # Status and ca instead report the deployed services, including stopped ones.
  if [ "$scope" = start ]; then
    set --
  else
    set -- -a
    format='{{if ne (lower (.Label "com.docker.compose.oneoff")) "true"}}'"$format"'{{end}}'
  fi
  rows=$(docker_cleared -- ps "$@" --no-trunc --filter label=com.docker.compose.project=mindsprout-stack \
    --format "$format" 2>/dev/null) || return 1
  while read -r id service state image ports; do
    # A rolling replacement of app or db does not prevent reading a unique proxy's CA.
    if [ "$scope" = proxy ] && [ "$service" != proxy ]; then continue; fi
    case $service in app|db|proxy) ;; *) [ "$scope" != start ] || return 1; continue ;; esac
    case $state in created|restarting|running|removing|paused|exited|dead) ;; *) return 1 ;; esac
    case $service in
      app)
        [ "$app" = absent ] || return 1
        app=$state
        case $image in
          mindsprout-app:????????????)
            candidate=${image#mindsprout-app:}
            case $candidate in *[!0123456789abcdef]*) ;; *) tag=$candidate ;; esac ;;
        esac
        [ "$tag" != unknown ] || return 1 ;;
      db) [ "$db" = absent ] || return 1; db=$state ;;
      proxy)
        [ "$proxy" = absent ] || return 1
        case $id in ''|*[!0123456789abcdef]*) return 1 ;; esac
        proxy=$state proxy_id=$id ;;
    esac
    for port in $ports; do
      if [ -n "$expected" ]; then
        case ${port%,} in
          *'->'*) [ "$service:${port%,}" = "proxy:$expected->443/tcp" ] || return 1 ;;
          *:*) return 1 ;;
          [0-9]*/tcp | [0-9]*/udp | [0-9]*/sctp) continue ;;
          *) return 1 ;;
        esac
      fi
      case $port in *'->'*) address=${port%%->*} ;; *) continue ;; esac
      case $address in *[!0-9a-fA-F:.\[\]]*) return 1 ;; esac
      addresses="${addresses:+$addresses }$address"
    done
  done <<EOF_ROWS
$rows
EOF_ROWS
}

# Print only the verified proxy ID. In loopback mode the one expected port
# must be present, even if the rest of the inventory looks healthy.
started_proxy() (
  deployment_snapshot start "$2" && [ "$tag" = "$1" ] &&
    [ "$app:$db:$proxy" = running:running:running ] &&
    { [ -z "$2" ] || [ "$addresses" = "$2" ]; } &&
    printf '%s\n' "$proxy_id"
)

# Reject partial reads, other PEM objects or multiple roots before publishing anything.
single_root() {
  # Avoid restoring a temporary locale in the wrapper's forked bash on macOS (#938).
  env LC_ALL=C awk '
    NR == 1 && $0 == "-----BEGIN CERTIFICATE-----" { next }
    NR > 2 && !last && $0 == "-----END CERTIFICATE-----" { last=NR; next }
    NR == 1 || last || !/^[A-Za-z0-9+\/]+=*$/ { bad=1 }
    END { exit (bad || !last || last != NR) }'
}

proxy_root() (
  [ -n "$proxy_id" ] || exit 1
  pem=$(docker_cleared "$@" -- exec "$proxy_id" cat /data/caddy/pki/authorities/local/root.crt 2>/dev/null) &&
    printf '%s\n' "$pem" | single_root && printf '%s\n' "$pem"
)

deploy_ca() (
  [ ! -e "$SECRETS_FILE" ] || secrets_checked || exit 1
  if ! deployment_snapshot proxy || ! proxy_root; then refuse 1 'proxy: cannot read the root certificate'; fi
)

# One request, shared with the health wait. Keep the site in the URL for TLS, but route
# the socket to loopback even for a literal IP. Trust no system CA directory or curlrc.
deployment_health() (
  site=$1 listen=$2 proxy_id=$3
  [ -n "$proxy_id" ] && site_address "$site" || exit 1
  port=443
  if [ -n "$listen" ]; then
    loopback_listen "$listen" || exit 1
    port=${listen#loopback:}
  fi
  trust=$(mktemp -d "$DEPLOY_DIR/.health.XXXXXX") || exit 1
  trap 'rm -rf "$trust"' EXIT
  trap 'exit 1' HUP INT TERM
  deadline=${4:-}
  set --
  if [ -n "$deadline" ]; then set -- --until "$deadline"; fi
  proxy_root "$@" >"$trust/root.crt" || exit 1
  # Cap both time and bytes: a stuck proxy or an error page must not stall status.
  budget=5
  if [ -n "$deadline" ]; then
    # Fetching the root also consumes time from up's health wait.
    now=$(date +%s) || exit 1
    left=$((deadline - now))
    [ "$left" -gt 0 ] || exit 1
    [ "$left" -ge "$budget" ] || budget=$left
  fi
  answer=$(env -i PATH="$PATH" HOME="$HOME" curl -q --silent --fail --noproxy '*' --max-time "$budget" --max-filesize 2048 \
    --cacert "$trust/root.crt" --capath "$trust" --connect-to "$site:$port:127.0.0.1:$port" \
    --write-out '%{http_code}' "https://$site:$port/api/healthz") || exit 1
  # The compact JSON emitted by the health route followed by the HTTP status.
  case $answer in
    '{"status":"ok","checks":{"db":"ok"}}200'|'{"status":"ok","checks":{"db":"not-configured"}}200') ;;
    *) exit 1 ;;
  esac
)

deploy_status() (
  site=$(deploy_setting SITE_ADDRESS) && listen=$(deploy_setting LISTEN) || exit 1
  deployment_snapshot || refuse 1 'status: cannot list project containers'
  if [ -z "$rows" ]; then
    echo 'no deployment is running'
    exit 1
  fi
  printf 'tag: %s\napp: %s\ndb: %s\nproxy: %s\npublished: %s\n' "$tag" "$app" "$db" "$proxy" "${addresses:-none}"
  if deployment_health "$site" "$listen" "$proxy_id" 2>/dev/null && [ "$app:$db:$proxy" = running:running:running ]; then
    echo 'health: ok'
  else
    echo 'health: no answer'
    exit 1
  fi
)
