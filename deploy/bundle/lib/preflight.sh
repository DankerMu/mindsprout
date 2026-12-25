# deploy/bundle/lib/preflight.sh: D7. No bind probes, container starts or filesystem writes.
# shellcheck shell=sh

# A missing directory must be creatable by the single mkdir in secrets init.
preflight_directory() (
  dir=$DEPLOY_DIR
  while [ "$dir" != / ] && [ "${dir%/}" != "$dir" ]; do dir=${dir%/}; done
  if [ ! -e "$dir" ]; then
    [ ! -L "$dir" ] || exit 1
    dir=$(dirname "$dir") || exit 1
  fi
  [ -d "$dir" ] && [ -w "$dir" ] && [ -x "$dir" ] || exit 1
  printf '%s\n' "$dir"
)

# Linux exposes local TCP listeners in procfs, including on a host with no ss or netstat.
# The local rehearsal on Darwin instead uses the stock netstat, in numeric mode.
preflight_sockets() {
  case $1 in
    Linux)
      cat /proc/net/tcp || return 1
      # IPv6 can be disabled. Only accept a failed read if the table is absent.
      if ! cat /proc/net/tcp6; then
        tables=$(ls -1 /proc/net/) || return 1
        printf '%s\n' "$tables" | awk '/^tcp$/ { v4=1 } /^tcp6$/ { v6=1 } END { exit (!v4 || v6) }'
      fi ;;
    Darwin) netstat -an -p tcp ;;
    *) return 1 ;;
  esac
}

# Check both published bindings (including NAT without a listening process) and host
# listeners. A proxy can have both. A container-only exposed port has no "->".
preflight_free() (
  printf '%s\n--\n%s\n' "$published" "$sockets" | LC_ALL=C awk -v port="$1" -v loop="$2" '
    function address(ip) {
      if (ip == "127.0.0.1") return "local"
      if (ip == "[::]" || ip == "::") return "v6"
      if (ip ~ /^0[.]0[.]0[.]0$/) return "v4"
      return ip == "*" ? "any" : "specific"
    }
    function listener(a) {
      if (a == "specific") { if (!loop) busy = 1 }
      else if (a == "any") { if (!own["v4"] && !own["v6"]) busy = 1 }
      else if (!own[a]) busy = 1
    }
    $0 == "--" { kernel = 1; next }
    !kernel && NF {
      if ($1 != "other" && $1 != "proxy") { bad = 1; next }
      for (i=2; i<=NF; i++) {
        sub(/,$/, "", $i)
        if ($i ~ /^[0-9]+(-[0-9]+)?\/(tcp|udp|sctp)$/ || $i ~ /\/(udp|sctp)$/) continue
        if ($i !~ /:[0-9]+(-[0-9]+)?->[0-9]+(-[0-9]+)?\/tcp$/) { bad = 1; next }
        host = $i; sub(/->.*/, "", host)
        ip = host; sub(/:[^:]+$/, "", ip)
        sub(/^.*:/, "", host)
        count = split(host, bounds, "-")
        a = address(ip)
        if ((loop && a == "specific") || port < bounds[1] || port > bounds[count]) continue
        if ($1 == "proxy") own[a] = 1; else foreign = 1
      }
      next
    }
    $1 == "sl" && $2 == "local_address" { header = 1; next }
    $1 == "Active" && $2 == "Internet" { header = 1; next }
    $4 == "0A" {
      split($2, addr, ":")
      if (addr[2] != sprintf("%04X", port)) next
      if (addr[1] ~ /^0+$/) listener(length(addr[1]) == 8 ? "v4" : "v6")
      else if (addr[1] == "0100007F" || addr[1] == "0000000000000000FFFF00000100007F") listener("local")
      else listener("specific")
    }
    /^tcp/ && $NF == "LISTEN" {
      ip = $4; sub(/[.][^.]+$/, "", ip)
      if ($4 ~ ("[.]" port "$")) listener(address(ip))
    }
    END { exit (!header || bad || foreign || busy) }'
)

# D6 requires whole-file validation before even the daemon probe. Keep the checked
# selection for the ports step without passing through external diagnostics.
preflight_settings() {
  ports='80 443' loop=0 note=''
  if [ -e "$SECRETS_FILE" ] || [ -L "$SECRETS_FILE" ]; then
    [ -f "$SECRETS_FILE" ] || refuse 1 'ports: cannot read LISTEN'
    if ! listen=$(deploy_setting LISTEN 2>&1); then
      line=${listen#deploy: line }
      line=${line%% *}
      case $line in
        '' | *[!0-9]*) refuse 1 'ports: cannot read LISTEN' ;;
        *) refuse 1 "ports: invalid secrets file at line $line" ;;
      esac
    fi
    if [ -n "$listen" ]; then
      loopback_listen "$listen" || refuse 1 'ports: invalid LISTEN'
      ports=${listen#loopback:} loop=1
    fi
  else
    note=' (no secrets file, checking 80 and 443)'
  fi
}

preflight_ports() (
  # Ask the Docker CLI to compare both Compose labels. No container names or arbitrary
  # label values enter the port listing.
  format='{{if and (eq (.Label "com.docker.compose.project") "mindsprout-stack") (eq (.Label "com.docker.compose.service") "proxy")}}proxy{{else}}other{{end}} {{.Ports}}'
  published=$(docker_cleared -- ps --no-trunc --format "$format" 2>/dev/null) ||
    refuse 1 "ports: cannot list Docker publications$note"
  sockets=$(preflight_sockets "$1" 2>/dev/null) || refuse 1 "ports: cannot list TCP listeners$note"
  for port in $ports; do
    preflight_free "$port" "$loop" 2>/dev/null || refuse 1 "ports: cannot use port $port$note"
  done
  printf 'ports: %s ok%s\n' "$ports" "$note"
)

deploy_preflight() (
  machine=$(uname -sm 2>/dev/null) || refuse 1 'architecture: cannot identify host'
  arch=${machine##* }
  case $arch in
    x86_64 | amd64) result=ok ;;
    '' | *[!a-zA-Z0-9_-]*) refuse 1 'architecture: unknown host' ;;
    *) [ "${DEPLOY_EMULATED:-}" = 1 ] || refuse 1 "architecture: $arch is not amd64"
       result=emulated ;;
  esac
  preflight_settings
  docker_cleared -- info >/dev/null 2>&1 || refuse 1 'Docker: daemon unavailable without sudo'
  docker_cleared -- compose version >/dev/null 2>&1 || refuse 1 'Compose: docker compose version failed'
  dir=$(preflight_directory 2>/dev/null) || refuse 1 'directory: cannot write or create the deployment directory'
  # POSIX df reports KiB with -k. Compare with 10 decimal GB, inclusive.
  space=$(LC_ALL=C df -Pk "$dir" 2>/dev/null) || refuse 1 'disk: cannot measure free space'
  printf '%s\n' "$space" |
    LC_ALL=C awk 'NR == 2 && $4 ~ /^[0-9]+$/ && $4 * 1024 >= 10000000000 { ok=1 } END { exit !ok }' 2>/dev/null ||
    refuse 1 'disk: cannot confirm 10 GB free'
  checked=$(preflight_ports "${machine%% *}") || exit 1
  command -v curl >/dev/null 2>&1 || refuse 1 'curl: command not found'

  # Delay output until all checks pass, so every refusal is just one diagnostic.
  printf '%s\n' "architecture: $arch ($result)" 'Docker: ok' 'Compose: ok' 'directory: ok' 'disk: ok' "$checked" 'curl: ok'
)
