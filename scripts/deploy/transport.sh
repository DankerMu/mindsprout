# scripts/deploy/transport.sh: target handling shared by the wrapper and deploy:ship.
clear_transport_environment() {
  local name
  for name in $(compgen -e); do
    case $name in DEPLOY_SECRET_* | DEPLOY_EMULATED | DEPLOY_REQUIRE_LOOPBACK) unset "$name" ;; esac
  done
}

# run_on_target ARG...: runs `./deploy ARG...` in <DEPLOY_DIR>/bundle/ of the target read_target set,
# over ssh on DEPLOY_SSH with DEPLOY_REQUIRE_LOOPBACK=1, or here with local and DEPLOY_EMULATED=1. It
# passes DEPLOY_DIR, the output and the exit status, and no DEPLOY_SECRET_ variable (design D6).
run_on_target() (
  clear_transport_environment
  if [ "$DEPLOY_TRANSPORT" = local ]; then
    cd "$DEPLOY_DIR/bundle" || exit 1
    export DEPLOY_DIR DEPLOY_EMULATED=1
    exec ./deploy "$@"
  fi
  # The target's login shell may itself supply a secret that takes priority over
  # stdin, or turn on emulation. Strip those exports there too, before ./deploy.
  # Use only POSIX builtins, without putting the listing in a child argument.
  command='set +ax; { unset DEPLOY_EMULATED _ms && _ms=$(export -p) || exit 1; '
  command+='while [ "$_ms" != "${_ms#*DEPLOY_SECRET_}" ]; do _ms=${_ms#*DEPLOY_SECRET_}; '
  command+='unset "DEPLOY_SECRET_${_ms%%[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_]*}" || exit 1; done; unset _ms; } 2>/dev/null && '
  command+="cd $(quote "$DEPLOY_DIR/bundle") && DEPLOY_DIR=$(quote "$DEPLOY_DIR") DEPLOY_REQUIRE_LOOPBACK=1 ./deploy"
  for arg in "$@"; do command+=" $(quote "$arg")"; done
  exec ssh -- "$DEPLOY_SSH" "$command"
)
# quote WORD: WORD in single quotes, for the command line a POSIX shell on the server reads.
quote() { local q="'" && printf "'%s'" "${1//$q/$q\\$q$q}"; }
