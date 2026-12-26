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
  same "$(cat "$CALLS/ssh.1.args")" "$(printf '%s\n' -N -T -S none -o ControlMaster=no -o ForkAfterAuthentication=no \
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

test_tunnel_preserves_the_alias_and_inclusive_port_boundaries() {
  local port
  for port in 9443 1024 65535; do
    rm -f "$CALLS"/ssh.1.*
    TUNNEL_HOST=example-alias tunnel_fixture "DEPLOY_TUNNEL_PORT=$port"
    tunnel_run
    same "$rc" 0 "tunnel on port $port"
    tunnel_forward "$port" example-alias
  done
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
const command = spawn('bash', [script], { env: { PATH, HOME }, detached: true, stdio: 'ignore' });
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
  same "$(state)" "$before" 'interrupted tunnel changed the target'
}
