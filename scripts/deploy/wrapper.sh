#!/usr/bin/env bash
# scripts/deploy/wrapper.sh: the one wrapper of design D7. Each pnpm deploy:<bundle command> runs
# `bash scripts/deploy/wrapper.sh <bundle command> [ARG...]` from the repository root.
# Resolve without starting a child that inherits a deployment input variable.
here=${BASH_SOURCE[0]%/*}
[ "$here" != "${BASH_SOURCE[0]}" ] || here=.
. "$here/target.sh" && . "$here/transport.sh"
# run_wrapper COMMAND [ARG...]: reads the target, runs `./deploy COMMAND ARG...` on it and passes the
# output and the exit status on. pnpm deploy:secrets set and pnpm deploy:ca call it without the
# arguments they keep for themselves.
run_wrapper() { read_target && run_on_target "$@"; }
[ "${BASH_SOURCE[0]}" != "$0" ] || run_wrapper "$@"
