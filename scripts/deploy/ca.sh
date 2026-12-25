#!/usr/bin/env bash
# The destination belongs to this wrapper. Only publish a complete successful read.
set +ax -eu
here=$(dirname "${BASH_SOURCE[0]}")
. "$here/wrapper.sh"
. "$here/../../deploy/bundle/lib/status.sh"
if [ "$#" -ne 1 ] || [ -z "$1" ]; then echo 'usage: pnpm deploy:ca <file>' >&2; exit 2; fi
dest=$1
case $dest in /*) ;; *) dest=./$dest ;; esac
cert=$(run_wrapper ca) || exit $?
printf '%s\n' "$cert" | single_root || { echo 'deploy:ca: invalid proxy certificate' >&2; exit 1; }
write_error() { echo 'deploy:ca: cannot write certificate' >&2; exit 1; }
if [ -d "$dest" ] || [ -L "$dest" ]; then write_error; fi
tmp=$(mktemp "$dest.XXXXXX" 2>/dev/null) || write_error
trap 'rm -f "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
{ printf '%s\n' "$cert" >"$tmp" && mv -f "$tmp" "$dest"; } 2>/dev/null || write_error
