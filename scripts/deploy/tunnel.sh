#!/usr/bin/env bash
# The local end and the target end use the same port, exclusively on IPv4 loopback.
set +ax -u
shopt -u nocasematch
. "${BASH_SOURCE[0]%/*}/wrapper.sh" || exit 1

tunnel_fail() { printf 'deploy:tunnel: %s\n' "$2" >&2; exit "$1"; }
[ "$#" -eq 0 ] || tunnel_fail 2 'takes no argument'
read_target || exit 1
[ "$DEPLOY_TRANSPORT" = ssh ] || tunnel_fail 1 'the local transport has no tunnel'
clear_transport_environment

# A terminal interrupt or a signal to this script alone must also end the SSH
# child. Bash ignores SIGINT in asynchronous children, so forward TERM and reap.
stop_tunnel() {
  trap '' HUP INT TERM
  if [ -n "${!:-}" ]; then
    kill -TERM "$!" 2>/dev/null || :
    wait "$!" 2>/dev/null || :
  fi
  exit "$1"
}
trap 'stop_tunnel 129' HUP
trap 'stop_tunnel 130' INT
trap 'stop_tunnel 143' TERM

# Configured forwards accumulate with -L. Ignore both config files and require a
# directly resolvable destination. Disable sharing and forking to own the listener.
endpoint=127.0.0.1:$DEPLOY_TUNNEL_PORT
ssh -F none -N -T -S none -o ControlMaster=no -o ForkAfterAuthentication=no \
  -o ExitOnForwardFailure=yes -o GatewayPorts=no -o ClearAllForwardings=no -o PermitLocalCommand=no \
  -L "$endpoint:$endpoint" -- "$DEPLOY_SSH" >/dev/null 2>&1 &
wait "$!" || tunnel_fail "$?" 'SSH forwarding failed'
