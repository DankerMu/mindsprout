#!/usr/bin/env bash
# scripts/deploy/secrets.sh: pnpm deploy:secrets (D6, D7). Only set consumes a local value.
set +ax -u # inherited tracing or allexport must not publish a value
shopt -u nocasematch # BASHOPTS must not turn LIST into a request to start the transport

# Resolve an explicit source before sourcing scripts that may use that name themselves.
# Accept exported identifiers only, never array subscripts or shell expressions.
if [[ $# = 4 && $1 = set && $3 = --from-env ]]; then
  case $4 in
    '' | [0123456789]* | *[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_]*)
      echo 'deploy: --from-env needs a variable name' >&2; exit 2 ;;
  esac
  if [ "$4" = "$2" ]; then
    echo "deploy: cannot read $4 under its bare name" >&2; exit 2
  fi
  if [[ $'\n'$(compgen -e)$'\n' != *$'\n'"$4"$'\n'* || -z ${!4-} ]]; then
    echo "deploy: $4 is unset or empty" >&2; exit 2
  fi
  export -n "${4?}" || exit 2
  set -- "$1" "$2" "$3" "${!4}"
fi

case ${BASH_SOURCE[0]} in
  */*) . "${BASH_SOURCE[0]%/*}/wrapper.sh" || exit 1 ;;
  *) . ./wrapper.sh || exit 1 ;;
esac
. "$here/../../deploy/bundle/lib/common.sh" || exit 1

# Read one line with echo off. With NUL as the delimiter a NUL returns an empty
# character instead of quietly disappearing as it does with a normal Bash read.
prompt_setting() {
  [ -t 0 ] || refuse 2 "no value for $1"
  unset saved ch malformed
  malformed=''
  saved=$(stty -g 2>/dev/null) || refuse 2 "cannot read the terminal for $1"
  trap 'stty "$saved"' EXIT
  trap 'exit 1' HUP INT PIPE TERM
  stty -echo 2>/dev/null || refuse 2 "cannot turn off echo for $1"
  printf 'value of %s: ' "$1" >&2 || exit 1
  while IFS= read -r -d '' -n 1 ch; do
    # Drain even a malformed line, so its tail is never left for the invoking shell.
    [ -n "$ch" ] || malformed=yes
    [ "$ch" != $'\n' ] || break
    setting+=$ch
  done
  printf '\n' >&2 || exit 1
  stty "$saved" || exit 1
  trap - EXIT HUP INT PIPE TERM
  if [[ -n $malformed || ${ch:-} != $'\n' ]]; then refuse 2 "cannot read $1"; fi
}

wrapper_set() {
  local usage='secrets set <KEY> [<value> | --from-env <NAME>]'
  case ${1:-} in '' | *[!ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_]*) refuse 2 "$usage" ;; esac
  listed "$1" "$PLAIN_KEYS $API_KEYS" || refuse 2 "$1 is not a key secrets set writes"
  unset setting
  case $# in
    1) set -- "$1" "DEPLOY_SECRET_$1"
       setting=${!2-}
       if [ -z "$setting" ]; then
         clear_transport_environment
         prompt_setting "$1"
       fi ;;
    2) [ "$2" != --from-env ] || refuse 2 "$usage"
       listed "$1" "$PLAIN_KEYS" || refuse 2 "$1 is a secret key, whose value is never an argument"
       setting=$2 ;;
    3) [ "$2" = --from-env ] || refuse 2 "$usage"
       setting=$3 ;;
    *) refuse 2 "$usage" ;;
  esac
  # One nonempty literal line only. The bundle command owns setting-specific validation.
  case $setting in
    '' | *$'\n'* | *$'\r'* | *"'"* | *\\*) refuse 2 "invalid value for $1" ;;
  esac
  printf '%s\n' "$setting" | run_wrapper secrets set "$1"
}

case ${1:-} in
  init | list) run_wrapper secrets "$@" ;;
  set) shift; wrapper_set "$@" ;;
  *) refuse 1 'pnpm deploy:secrets takes the subcommand init, set or list' ;;
esac
