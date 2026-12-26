# scripts/deploy/tunnel.test.sh: only the harness's ssh sees the synthetic destination.
TUNNEL=$REPO/scripts/deploy/tunnel.sh

tunnel_fixture() {
  recording_bundle
  target "DEPLOY_DIR=$TARGET" "DEPLOY_SSH=${TUNNEL_HOST:-ops@acceptance.example}" "$@"
  before=$(state)
  printf '%s\n' '#!/bin/sh' 'exit 0' >"$CALLS/ssh.reply"
  chmod +x "$CALLS/ssh.reply"
}

tunnel_run() {
  run DEPLOY_SECRET_OPENAI_API_KEY="$SECRET" DEPLOY_SSH=elsewhere.example DEPLOY_TUNNEL_PORT=9999 \
    DEPLOY_TRANSPORT=local DEPLOY_EMULATED=1 DEPLOY_REQUIRE_LOOPBACK=1 bash "$TUNNEL" "$@"
  no_leak
  same "$(state)" "$before" "tunnel changed the target"
  [ ! -e "$T/record.args" ] || fail "a bundle command ran"
  same "$(calls docker)|$(calls curl)" '0|0' 'tunnel started a deployment operation'
}

tunnel_forward() {
  local port=$1 destination=$2
  same "$(calls ssh)" 1 'one SSH process'
  lacks "$CALLS/ssh.1.env" DEPLOY_SECRET_
  lacks "$CALLS/ssh.1.env" DEPLOY_EMULATED
  lacks "$CALLS/ssh.1.env" DEPLOY_REQUIRE_LOOPBACK
  same "$(cat "$CALLS/ssh.1.args")" "$(printf '%s\n' -F none -N -T -S none -o ControlMaster=no -o ForkAfterAuthentication=no \
    -o ExitOnForwardFailure=yes -o GatewayPorts=no -o ClearAllForwardings=no -o PermitLocalCommand=no \
    -L "127.0.0.1:$port:127.0.0.1:$port" -- "$destination")" "only the configured loopback forward"
}

test_tunnel_defaults_to_8443_at_the_configured_destination() {
  tunnel_fixture
  tunnel_run
  same "${rc:?}|$(cat "$T/out" "$T/err")" '0|' "default tunnel"
  tunnel_forward 8443 ops@acceptance.example
  has "$REPO/package.json" '"deploy:tunnel": "bash scripts/deploy/tunnel.sh"'
}

test_tunnel_preserves_the_destination_and_inclusive_port_boundaries() {
  local port
  for port in 9443 1024 65535; do
    rm -f "$CALLS"/ssh.1.*
    TUNNEL_HOST=example-alias tunnel_fixture "DEPLOY_TUNNEL_PORT=$port"
    tunnel_run
    same "$rc" 0 "tunnel on port $port"
    tunnel_forward "$port" example-alias
  done
}

test_tunnel_ignores_ambient_forwards_and_alias_rewrites() {
  TUNNEL_HOST=example-alias tunnel_fixture
  # Only the stub reads these synthetic directives. LocalForward is additive even
  # when the command line specifies an explicit loopback listener.
  cat >"$T/home/ambient" <<'CONFIG'
Host *
  LocalForward *:9000 127.0.0.1:9000
  Include extra
Host example-alias
  HostName rewritten.example
CONFIG
  echo 'LocalForward *:9001 127.0.0.1:9001' >"$T/home/extra"
  cat >"$CALLS/ssh.reply" <<'STUB'
#!/bin/sh
cd "$HOME" || exit 1
config=ambient
while [ "$#" -gt 0 ]; do
  case $1 in
    -F) config=$2; shift ;;
    -L) echo "$2" >>forwards; shift ;;
    --) shift; break ;;
  esac
  shift
done
echo "$1" >destination
if [ "$config" != none ]; then
  awk -v host="$1" '
    $1 == "Host" { matchHost = ($2 == "*" || $2 == host) }
    matchHost && $1 == "HostName" { print $2 > "destination" }
    matchHost && $1 == "LocalForward" { print $2 ":" $3 }
    matchHost && $1 == "Include" { while ((getline line < $2) > 0) {
      split(line, fields); print fields[2] ":" fields[3]
    } }
  ' ambient >>forwards
fi
STUB
  tunnel_run
  same "$rc" 0 'isolate tunnel'
  same "$(cat "$T/home/destination")|$(cat "$T/home/forwards")" \
    'example-alias|127.0.0.1:8443:127.0.0.1:8443' 'destination and listeners'
  tunnel_forward 8443 example-alias
}

test_tunnel_refuses_out_of_range_or_invalid_ports_without_ssh() {
  local port
  for port in 443 65536 https; do
    tunnel_fixture "DEPLOY_TUNNEL_PORT=$port"
    tunnel_run
    refused DEPLOY_TUNNEL_PORT
    same "$(calls ssh)" 0 "bad tunnel port"
  done
}

test_tunnel_refuses_local_transport_even_with_a_destination() {
  tunnel_fixture DEPLOY_TRANSPORT=local
  tunnel_run
  refused local
  same "$(calls ssh)" 0 "local target"
}

test_tunnel_refuses_extra_arguments_without_printing_them() {
  tunnel_fixture
  tunnel_run "$SECRET"
  refused 'takes no argument'
  same "$(calls ssh)" 0 "unexpected argument"
}

test_tunnel_reports_an_ssh_failure_once_without_repeating_diagnostics() {
  tunnel_fixture
  cat >"$CALLS/ssh.reply" <<'STUB'
#!/bin/sh
echo made-up-'value'-7900 >&2
echo unexpected
exit 255
STUB
  tunnel_run
  refused 'deploy:tunnel'
  same "$rc" 255 'SSH failure status'
  tunnel_forward 8443 ops@acceptance.example
}

test_tunnel_interrupt_ends_the_command_and_its_ssh_process() {
  tunnel_fixture
  ln -s "$(command -v sleep)" "$HB/sleep"
  cat >"$CALLS/ssh.reply" <<'STUB'
#!/bin/sh
echo "$$" >"$HOME/pid.tmp" && mv "$HOME/pid.tmp" "$HOME/pid"
exec sleep 30
STUB
  # Bash ignores SIGINT for jobs it launches asynchronously. Use a fresh process group
  # and interrupt the foreground command alone to verify it also reaps its child.
  "$HOST_NODE" --input-type=module - "$TUNNEL" "$HB" "$T/home" <<'NODE' || fail "interrupt lifecycle"
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import assert from 'node:assert/strict';
const [script, PATH, HOME] = process.argv.slice(2);
// Match the harness locale even though Node starts this Bash outside run().
const command = spawn('bash', [script], { env: { PATH, HOME, LANG: 'C' }, detached: true, stdio: 'ignore' });
const exited = once(command, 'exit');
const deadline = Date.now() + 5000;
try {
  while (!existsSync(HOME + '/pid') && command.exitCode === null && Date.now() < deadline) await pause(10);
  const pid = Number(readFileSync(HOME + '/pid', 'utf8'));
  assert.ok(pid > 1);
  process.kill(pid, 0);
  assert.ok(command.kill('SIGINT'));
  const [code, signal] = await Promise.race([exited, pause(5000, [], { ref: false })]);
  assert.ok(code === 130 || signal === 'SIGINT');
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
} finally {
  try { process.kill(-command.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
}
NODE
  tunnel_forward 8443 ops@acceptance.example
  has "$CALLS/ssh.1.env" 'LANG=C'
  same "$(state)" "$before" 'interrupted tunnel changed the target'
}
