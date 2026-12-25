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
  command="cd $(quote "$DEPLOY_DIR/bundle") && DEPLOY_DIR=$(quote "$DEPLOY_DIR") DEPLOY_REQUIRE_LOOPBACK=1 ./deploy"
  for arg in "$@"; do command+=" $(quote "$arg")"; done
  exec ssh -- "$DEPLOY_SSH" "$command"
)
# quote WORD: WORD in single quotes, for the command line a POSIX shell on the server reads.
quote() { local q="'" && printf "'%s'" "${1//$q/$q\\$q$q}"; }
