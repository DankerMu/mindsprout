#!/usr/bin/env bash
# scripts/deploy/secrets.sh: pnpm deploy:secrets (design D6, D7). `init` and `list` are plain wrappers: each runs
# `./deploy secrets init` or `list` and what follows on the target. Every other subcommand, and none, is refused with one
# fixed line before the target is read: no argument comes back, a value typed after it included.
. "$(dirname "${BASH_SOURCE[0]}")/wrapper.sh"
shopt -u nocasematch # BASHOPTS must not turn LIST into a request to start the transport
case ${1:-} in
  init | list) run_wrapper secrets "$@" ;;
  *) { echo "pnpm deploy:secrets takes the subcommand init or list" >&2; exit 1; } ;;
esac
