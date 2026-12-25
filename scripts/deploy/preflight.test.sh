# scripts/deploy/preflight.test.sh: synthetic Docker, Linux procfs and Darwin netstat snapshots.
# The only Docker actions the stub accepts are read-only. Docker stderr is intentionally unsafe.
pf_host() {
  local cmd
  printf '%s\n' 'Linux x86_64' >machine
  printf 'sl local_address rem_address st\n' >sockets
  printf '%s\n' 'Filesystem 1024-blocks Used Available Capacity Mounted on' 'disk 40000000 937500 39062500 3% /' >space
  : >published
  tool_recorder args && record_tools
  tool cat "$(cat <<'PROC'
case "$1" in
  /proc/net/tcp) set -- "$HOME/../sockets" ;;
  /proc/net/tcp6) set -- "$HOME/../ipv6" ;;
esac
exec "$real" "$@"
PROC
)"
  tool ls "$(cat <<'PROC'
if [ "$*" = '-1 /proc/net/' ]; then
  echo tcp
  if [ -e "$HOME/../ipv6" ]; then echo tcp6; fi
  exit 0
fi
exec "$real" "$@"
PROC
)"
  for cmd in uname df netstat; do
    cat >"$HB/$cmd" <<'TOOLS'
#!/bin/sh
cd "$HOME/.." || exit 1
case "${0##*/} $1" in
  'uname -sm') cat machine ;;
  'df -Pk') printf '%s\n' "$2" >disk-path; cat space ;;
  'netstat -an') cat sockets ;;
  *) exit 8 ;;
esac
TOOLS
    chmod +x "$HB/$cmd"
  done
  printf 'sl local_address remote_address st\n' >ipv6
  cat >"$CALLS/docker.reply" <<'DOCKER'
#!/bin/sh
cd "$HOME/.." || exit 1
printf 'made-up-%s\nsecond line\n' value-7654 >&2
[ ! -e "fail-$1" ] || exit 7
case "$*" in
  info|'compose version') : ;;
  'ps --no-trunc --format '*)
    case "$4" in
      *'com.docker.compose.project'*'mindsprout-stack'*'com.docker.compose.service'*'proxy'*'.Ports'*) cat published ;;
      *) exit 6 ;;
    esac ;;
  *) exit 9 ;;
esac
DOCKER
  chmod +x "$CALLS/docker.reply"
}

pf_run() {
  local f before
  before=$(state) && : >"$T/record.args"
  rm -f "$CALLS"/docker.[0-9]* "$T/disk-path"
  run "DEPLOY_DIR=${DIR:-$TARGET}" "DEPLOY_EMULATED=${EMULATED:-}" "${LOAD_ENV[@]}" LISTEN=loopback:1234 \
    "${PF_SHELL:-sh}" "$TARGET/bundle/deploy" preflight "$@"
  no_leak
  lacks "$T/record.args" made-up-value && lacks "$T/record.args" made-up-shell
  same "$(state)" "$before" "preflight wrote to the deployment"
  same "$(calls curl)|$(calls ssh)" "0|0" "network calls"
  for f in "$CALLS"/docker.*.env; do
    [ -f "$f" ] || continue
    same "$(LC_ALL=C sort "$f")" "$(printf '%s\n' DOCKER_HOST=unix:///made-up/docker.sock "HOME=$T/home" "PATH=$HB")" "Docker environment"
  done
}

pf_ok() {
  same "${rc:?}|$(cat "$T/err")|$(calls docker)" "0||3" "preflight"
  same "$(awk -F: '{ print $1 }' "$T/out" | tr '\n' ' ')" 'architecture Docker Compose directory disk ports curl ' "the seven checks"
  has "$T/out" "$1"
}

test_preflight_reports_all_seven_checks_and_default_ports_without_a_file() {
  pf_host
  for PF_SHELL in "${SHELLS[@]}"; do
    pf_run && pf_ok 'no secrets file'
    has "$T/out" 80 && has "$T/out" 443
    same "$(cat disk-path)" "$TARGET" "df path"
    same "$(cat "$CALLS"/docker.{1,2}.args)" "$(printf 'info\ncompose\nversion')" "first two checks"
    has "$T/record.args" "$HB/awk"
  done
}
test_preflight_refuses_arguments() { pf_host && pf_run extra && refused 'preflight takes no argument'; }
test_preflight_architecture() { pf_host && echo 'Linux aarch64' >machine && pf_run && refused architecture; }
test_preflight_docker() { pf_host && : >fail-info && pf_run && refused Docker && same "$(calls docker)" 1 "early stop"; }
test_preflight_compose() { pf_host && : >fail-compose && pf_run && refused Compose && same "$(calls docker)" 2 "early stop"; }
test_preflight_curl() { pf_host && rm "$HB/curl" && pf_run && refused curl; }

test_preflight_absent_directory_uses_parent_without_creating_anything() {
  pf_host
  DIR="$T/not created" pf_run && pf_ok directory
  [ ! -e "$T/not created" ] || fail "directory created"
  same "$(cat disk-path)" "$T" "parent disk"
}
test_preflight_missing_parent() {
  pf_host && DIR="$T/missing/child" pf_run && refused directory
  [ ! -e "$T/missing" ] || fail "parent created"
}
pf_locked() {
  pf_host && mkdir locked && chmod 500 locked
  DIR="$T/locked$1" pf_run
  chmod 700 locked
  refused directory
  [ ! -e locked/child ] || fail "created child"
}
test_preflight_readonly_directory() { pf_locked ''; }
test_preflight_readonly_parent() { pf_locked /child; }
test_preflight_file_as_directory() { pf_host && DIR="$T/space" pf_run && refused directory; }

test_preflight_disk_threshold() {
  pf_host
  sed -n 1p space >header && { cat header; echo 'disk 10000000 234375 9765625 3% /'; } >space
  pf_run && pf_ok disk
  echo 'disk 10000000 234376 9765624 3% /' >line && cat header line >space
  pf_run && refused disk
}
pf_small_disk() {
  pf_host && sed 's/39062500/8789062/' space >small && mv small space
  DIR="$1" pf_run && refused disk
  [ ! -e "$T/absent" ] || fail "created directory on small disk"
}
test_preflight_too_little_space() { pf_small_disk "$TARGET"; }
test_preflight_too_little_space_under_parent() { pf_small_disk "$T/absent"; }
test_preflight_unreadable_disk() { pf_host && rm space && pf_run && refused disk; }
test_preflight_unreadable_ports() { pf_host && rm sockets && pf_run && refused ports; }
test_preflight_docker_ports_failure() { pf_host && : >fail-ps && pf_run && refused ports; }
test_preflight_unrecognised_docker_ports() { pf_host && echo 'bad data' >published && pf_run && refused ports; }
test_preflight_malformed_tcp_source() { pf_host && echo 'other invalid->443/tcp' >published && pf_run && refused ports; }

pf_loopback() {
  pf_host
  printf "LISTEN='loopback:8443'\nOPENAI_API_KEY='made-up-value-7670'\n" >"$TARGET/secrets.env"
}
test_preflight_bad_listen_is_not_a_fallback_or_an_argument() {
  pf_host && echo "LISTEN='made-up-value-7671'" >"$TARGET/secrets.env"
  pf_run && refused ports
}
test_preflight_invalid_file() {
  pf_host && echo "made-up-value-7672" >"$TARGET/secrets.env"
  pf_run && refused ports && has "$T/err" 'line 1'
  same "$(calls docker)" 0 "malformed file"
}
pf_invalid_second() {
  pf_host
  printf "%s\n" "OPENAI_API_KEY='made-up-value-7672'" "$1" >"$TARGET/secrets.env"
  for PF_SHELL in "${SHELLS[@]}"; do
    rm -f fail-info
    for daemon in available unavailable; do
      [ "$daemon" = available ] || : >fail-info
      pf_run && refused ports && has "$T/err" 'line 2'
      lacks "$T/err" OPENAI_API_KEY
      same "$(calls docker)" 0 "invalid second line with Docker $daemon"
    done
  done
}
test_preflight_malformed_second_line() { pf_invalid_second "OTHER='made-up-value-7679' extra"; }
test_preflight_duplicate_second_line() { pf_invalid_second "OPENAI_API_KEY='made-up-value-7679'"; }
test_preflight_absent_file_still_checks_80() {
  pf_host && echo '0: 00000000:0050 00000000:0000 0A' >>sockets
  pf_run && refused ports && has "$T/err" 80 && has "$T/err" 'no secrets file'
}
test_preflight_occupied_443_without_listen() {
  pf_host && echo "OPENAI_API_KEY='made-up-value-7673'" >"$TARGET/secrets.env"
  echo '0: 00000000000000000000000000000000:01BB 00000000000000000000000000000000:0000 0A' >>ipv6
  pf_run && refused ports && has "$T/err" 443
}
test_preflight_unreadable_ipv6_table() {
  pf_host && rm ipv6 && mkdir ipv6
  pf_run && refused ports
}
test_preflight_without_ipv6_table() {
  pf_host && rm ipv6
  pf_run && pf_ok ports
}
test_preflight_only_the_loopback_listener_matters() {
  pf_loopback
  printf '0: %s 00000000:0000 0A\n' 00000000:0050 0100007F:01BB 0100007F:20FC 0200007F:20FB >>sockets
  echo '1: 0100007F:20FB 0100007F:1234 01' >>sockets
  echo 'other 80/tcp, 443/tcp, 8443/tcp, 127.0.0.1:8443->443/udp, 127.0.0.2:8443->443/tcp' >published
  pf_run && pf_ok 8443
  echo '2: 0100007F:20FB 00000000:0000 0A' >>sockets
  pf_run && refused ports && has "$T/err" 8443
}
test_preflight_own_proxy_ports_can_be_in_use() {
  pf_host
  printf '0: %s 00000000:0000 0A\n' 00000000:0050 00000000:01BB >>sockets
  printf 'proxy %s:80->80/tcp, [::]:80->80/tcp, %s:443->443/tcp\n' "0.0.0".0 "0.0.0".0 >published
  pf_run && pf_ok ports
}
test_preflight_proxy_publication_does_not_hide_an_unrelated_listener() {
  pf_host && echo 'proxy 127.0.0.1:443->443/tcp' >published
  echo '0: 0200007F:01BB 00000000:0000 0A' >>sockets
  pf_run && refused ports && has "$T/err" 443
}
test_preflight_loopback_conflicts_with_a_docker_ipv6_wildcard() {
  pf_loopback && echo 'other :::8443->443/tcp' >published
  pf_run && refused ports && has "$T/err" 8443
}
test_preflight_docker_publication_without_host_listener() {
  pf_loopback && echo 'other 127.0.0.1:8443->443/tcp' >published
  pf_run && refused ports && has "$T/err" 8443
}
test_preflight_docker_range() {
  pf_loopback && echo 'other [::]:8440-8450->8440-8450/tcp' >published
  pf_run && refused ports && has "$T/err" 8443
}
test_preflight_darwin_emulation_and_own_loopback_proxy() {
  pf_loopback && echo 'Darwin arm64' >machine && echo 'Active Internet connections (including servers)' >sockets
  echo 'tcp4 0 0 127.0.0.1.8443 *.* LISTEN' >>sockets
  echo 'proxy 127.0.0.1:8443->443/tcp' >published
  target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET"
  run bash "$WRAPPER" preflight && pf_ok arm64
  : >published
  EMULATED=1 pf_run && refused ports && has "$T/err" 8443
}
test_preflight_wrapper_forwards_the_exact_refusal() {
  pf_host && : >fail-compose
  target DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET"
  pf_run && refused Compose
  local direct
  direct="${rc:?}|$(cat "$T/err")"
  run bash "$WRAPPER" preflight && refused Compose
  same "${rc:?}|$(cat "$T/err")|$(calls ssh)" "$direct|1" "wrapper"
  same "$(sed -n 's/^ *"deploy:preflight": "\(.*\)",*$/\1/p' "$REPO/package.json")" 'bash scripts/deploy/wrapper.sh preflight' "deploy:preflight"
}
