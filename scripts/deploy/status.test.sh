# shellcheck shell=bash
# The bundle in fresh A is newer than the running stack. Never consult its tag.
observe_fixture() {
  fresh A && tool_recorder args && record_tools
  printf "SITE_ADDRESS='%s'\n" "${1:-localhost}" >>"$TARGET/secrets.env"
  if [ "$#" = 0 ]; then echo "LISTEN='loopback:8443'" >>"$TARGET/secrets.env"; fi
  printf '%s\n' 'abc app running mindsprout-app:aaaaaaaaaaaa 3000/tcp' 'def db running postgres 5432/tcp' \
    'c01 proxy running caddy 80/tcp, 127.0.0.1:8443->443/tcp, 443/udp' >inventory
  observe_stubs
}

observe_stubs() {
  printf '%s\n' '-----BEGIN CERTIFICATE-----' 'ZmFrZQ==' '-----END CERTIFICATE-----' >root
  printf '%s' '{"status":"ok","checks":{"db":"ok"}}200' >answer
  cat >"$CALLS/docker.reply" <<'STUB'
#!/bin/sh
cd "$HOME/.." || exit 1
echo made-up-'value'-7733 >&2
if [ "$#" = 7 ] && [ "$1 $2 $3 $4 $5 $6" = 'ps -a --no-trunc --filter label=com.docker.compose.project=mindsprout-stack --format' ] &&
  [ "$7" = '{{if ne (lower (.Label "com.docker.compose.oneoff")) "true"}}{{.ID}} {{.Label "com.docker.compose.service"}} {{.State}} {{.Image}} {{.Ports}}{{end}}' ]; then
  cat inventory
elif [ "$#" = 4 ] && [ "$*" = 'exec c01 cat /data/caddy/pki/authorities/local/root.crt' ]; then
  cat root && [ ! -e unreadable ]
else
  : >unexpected-docker
  exit 1
fi
STUB
  cat >"$CALLS/curl.reply" <<'STUB'
#!/bin/sh
cd "$HOME/.." || exit 1
echo made-up-'value'-7734 >&2
[ ! -f order ] || echo health >>order
while [ "$#" -gt 0 ]; do
  case "$1" in
    --cacert) shift; cmp "$1" root || exit 8; echo "$1" >>trusted ;;
    --capath) shift; ls -A "$1" >trust-dir ;;
  esac
  shift
done
if [ -e warming ]; then rm warming; exit 7; fi
if [ -e late ]; then echo 1121 >clock; fi
cat answer && [ ! -e tls-failure ]
STUB
  chmod +x "$CALLS"/{curl,docker}.reply
}

observe() {
  local f before
  before=$(state)
  rm -f "$CALLS"/*.[0-9]* trusted trust-dir
  run "DEPLOY_DIR=$TARGET" "${LOAD_ENV[@]}" SITE_ADDRESS=override.example LISTEN=loopback:9999 HTTPS_PROXY=made-up-shell \
    "${OSHELL:-sh}" "$TARGET/bundle/deploy" "$@"
  no_leak
  [ ! -e unexpected-docker ] || fail 'unexpected Docker operation'
  lacks "$T/record.args" made-up-value && lacks "$T/record.args" made-up-shell
  same "$(state)" "$before" "target state"
  for f in "$CALLS"/docker.*.env; do
    [ -f "$f" ] || continue
    same "$(LC_ALL=C sort "$f")" "$(printf '%s\n' DOCKER_HOST=unix:///made-up/docker.sock "HOME=$T/home" "PATH=$HB")" "docker environment"
  done
}

observe_probe() {
  same "$(calls curl)" "${3:-1}" "health requests"
  local path n file cap
  for ((n=1;n<=${3:-1};n++)); do
    file=$CALLS/curl.$n.args
    path=$(sed -n "${n}p" trusted)
    [ -n "$path" ] && [ ! -e "$path" ] || fail "certificate cleanup"
    cap=5
    if [ "$n" = "${3:-1}" ]; then
      cap=${4:-5}
      same "$(cat trust-dir)" "${path##*/}" "only the proxy root"
    fi
    same "$(cat "$file")" "$(printf '%s\n' -q --silent --fail --noproxy '*' --max-time "$cap" --max-filesize 2048 \
      --cacert "$path" --capath "${path%/*}" --connect-to "$1:$2:127.0.0.1:$2" --write-out '%{http_code}' "https://$1:$2/api/healthz")" "verified HTTPS"
  done
}

observe_report() {
  same "${rc:?}|$(cat "$T/err")" "$1|" 'status exit'
  for f in 'tag: aaaaaaaaaaaa' "app: ${3:-running}" 'db: running' "proxy: ${4:-running}" "health: $2"; do has "$T/out" "$f"; done
}

test_observe_status_uses_live_tag_and_proxy_root_once() {
  local OSHELL
  observe_fixture
  for OSHELL in "${SHELLS[@]}"; do
    observe status && observe_report 0 ok && observe_probe localhost 8443
    same "$(grep '^published:' "$T/out")" 'published: 127.0.0.1:8443' "published address"
  done
}

observe_public() {
  local any="0.0.0".0
  observe_fixture "$1"
  sed -i.bak "s/127.0.0.1:8443/$any:80->80\/tcp, [::]:443/" inventory
  observe status && observe_report 0 ok && observe_probe "$1" 443
  has "$T/out" "$any:80" && has "$T/out" '[::]:443'
}
test_observe_dns_without_lookup() { observe_public mindsprout.corp.example; }
test_observe_ip_over_loopback() { observe_public "10.0.0".5; }

test_observe_no_deployment() {
  observe_fixture && : >inventory
  rm "$TARGET/secrets.env"
  observe status
  same "$rc|$(cat "$T/out" "$T/err")|$(calls curl)" '1|no deployment is running|0' "empty stack"
}
test_observe_failed_docker_query() { observe_fixture && rm inventory && observe status && refused 'status: cannot list'; }
test_observe_stopped_app() {
  observe_fixture && sed -i.bak 's/app running/app exited/' inventory
  observe status && observe_report 1 'no answer' exited && observe_probe localhost 8443
  has "$T/out" 127.0.0.1:8443
}
test_observe_proxy_absent() {
  observe_fixture && sed -i.bak '/proxy/d' inventory
  observe status && observe_report 1 'no answer' running absent
  same "$(calls curl)" 0 "no proxy"
}
test_observe_status_unreadable_certificate() {
  observe_fixture && touch unreadable
  observe status && observe_report 1 'no answer'
  same "$(calls curl)" 0 'cannot trust partial root'
}
test_observe_status_unverified_or_failed_response() {
  observe_fixture && touch tls-failure
  observe status && observe_report 1 'no answer' && observe_probe localhost 8443
}
test_observe_status_bad_health() {
  local reply
  observe_fixture
  for reply in '{"status":"ok"}302' '{"status":"degraded","checks":{"db":"ok"}}200' 'made-up-value-7735' ''; do
    printf %s "$reply" >answer
    observe status && observe_report 1 'no answer' && observe_probe localhost 8443
  done
}
test_observe_status_malformed_file_refused_before_docker() {
  observe_fixture && printf 'bad\n' >>"$TARGET/secrets.env"
  observe status && refused 'line 4'
  same "$(calls docker)" 0 'docker before file check'
}
test_observe_status_invalid_site() {
  observe_fixture 'made-up-value-7736/path'
  observe status && observe_report 1 'no answer'
  same "$(calls curl)" 0 "invalid site"
}
test_observe_status_invalid_listen() {
  observe_fixture localhost && echo "LISTEN='loopback:65536'" >>"$TARGET/secrets.env"
  observe status && observe_report 1 'no answer'
  same "$(calls curl)" 0 "invalid port"
}

test_observe_ca_one_root() {
  observe_fixture && observe ca
  same "$rc|$(cat "$T/err")|$(calls curl)" '0||0' ca
  cmp "$T/out" root || fail 'expected only the proxy certificate'
}
test_observe_ca_without_proxy() { observe_fixture && sed -i.bak '/proxy/d' inventory && observe ca && refused proxy; }
test_observe_ca_read_failure() { observe_fixture && touch unreadable && observe ca && refused proxy; }
test_observe_ca_partial_or_multiple() {
  observe_fixture && cp root valid
  head -2 valid >root && observe ca && refused proxy
  cat valid valid >root && observe ca && refused proxy
}
test_observe_ca_args() { observe_fixture && observe ca extra && refused 'ca takes'; }
test_observe_status_args() { observe_fixture && observe status extra && refused 'status takes'; }

CA_WRAPPER=$REPO/scripts/deploy/ca.sh
test_observe_ca_wrapper_writes_only_on_success() {
  observe_fixture && target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET"
  touch unreadable
  run bash "$CA_WRAPPER" "cert file"
  refused proxy
  [ ! -e 'cert file' ] || fail "wrote partial certificate"
  rm unreadable
  run bash "$CA_WRAPPER" "cert file"
  same "$rc|$(cat "$T/out" "$T/err")" '0|' "wrapped ca"
  cmp root 'cert file' || fail "missing certificate"
  [ ! -e unexpected-docker ] || fail 'unexpected Docker operation'
  no_leak
}
test_observe_ca_wrapper_file_failure() {
  observe_fixture && target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET"
  run bash "$CA_WRAPPER" missing/file
  refused 'write'
  [ ! -e unexpected-docker ] || fail 'unexpected Docker operation'
}
test_observe_ca_wrapper_needs_one_path() {
  run bash "$CA_WRAPPER"
  refused 'deploy:ca'
  run bash "$CA_WRAPPER" x y
  refused 'deploy:ca'
  same "$(calls ssh)" 0 'no target'
}
test_observe_ssh_wrappers() {
  observe_fixture && target DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET"
  cat >"$CALLS/ssh.reply" <<'STUB'
#!/bin/sh
case $3 in
  *"'ca'") cat root ;;
  *"'status'") echo health: ok ;;
  *"'secrets' 'list'"|*"'preflight'"|*"'load'"|*"'up'") echo recorded ;;
  *) exit 8 ;;
esac
STUB
  chmod +x "$CALLS/ssh.reply"
  run bash "$CA_WRAPPER" 'only here.crt'
  same "$rc" 0 'ca forwarded'
  cmp root 'only here.crt' || fail 'certificate'
  run bash "$WRAPPER" status
  same "$rc|$(cat "$T/out")|$(calls ssh)|$(calls curl)" '0|health: ok|2|0' 'server health only'
  local n=1 cmd
  for cmd in ca status preflight load up "secrets' 'list"; do
    if [ "$n" -gt 2 ]; then
      if [ "$n" = 6 ]; then run bash "$SECRETS_SH" list; else run bash "$WRAPPER" "$cmd"; fi
      same "$rc|$(cat "$T/out" "$T/err")" '0|recorded' "server reply"
    fi
    same "$(cat "$CALLS/ssh.$n.args")" "$(expected_ssh_args "'$cmd'")" 'one bundle command'
    n=$((n+1))
  done
  same "$(calls ssh)|$(calls docker)|$(calls curl)" '6|0|0' 'wrappers do no local work'
  no_leak
}
test_observe_ca_extra_pem_delimiter() {
  observe_fixture && echo '-----END CERTIFICATE-----' >>root && observe ca && refused proxy
}
test_observe_ca_malformed_file_refused_before_docker() {
  observe_fixture && echo 'bad' >>"$TARGET/secrets.env"
  observe ca && refused 'line 4'
  same "$(calls docker)" 0 "invalid file"
}
test_observe_status_ignores_one_off_containers() {
  observe_fixture && observe status && observe_report 0 ok
  has "$CALLS/docker.1.args" '{{if ne (lower (.Label "com.docker.compose.oneoff")) "true"}}'
}
test_observe_status_does_not_accept_an_ambiguous_service() {
  observe_fixture && echo 'def app exited mindsprout-app:bbbbbbbbbbbb' >>inventory
  observe status && refused status
  observe ca
  same "$rc" 0 'a duplicate app cannot hide the proxy'
  cmp root "$T/out" || fail 'missing proxy root'
}
test_observe_status_requires_a_deployed_tag() {
  observe_fixture && sed -i.bak 's/aaaaaaaaaaaa/made-up-value-7737/' inventory
  observe status && refused status
  observe ca
  same "$rc" 0 'an invalid app cannot hide the proxy'
  cmp root "$T/out" || fail 'missing proxy root'
}
test_observe_ca_ignores_an_invalid_db() {
  observe_fixture && echo 'add db invalid postgres' >>inventory
  observe ca
  same "$rc" 0 'an invalid db cannot hide the proxy'
  cmp root "$T/out" || fail 'missing proxy root'
  echo 'def proxy running caddy' >>inventory
  observe ca && refused proxy
}
