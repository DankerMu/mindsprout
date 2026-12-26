#!/bin/sh
# scripts/deploy/stub.sh: the harness's docker, curl and ssh. It records its arguments, one per line,
# and its environment in ../calls/<name>.<n>.*. An executable ../calls/<name>.reply, which a test
# writes, then answers the call with its output and exit status. Otherwise, as ssh it runs
# `ssh -- <destination> <command>` as a server's login shell would, from an environment holding
# nothing of the caller's but PATH and HOME.
tool=${0##*/} calls=${0%/*}/../calls n=1
while [ -e "$calls/$tool.$n.args" ]; do n=$((n + 1)); done
printf '%s\n' "$@" >"$calls/$tool.$n.args"
# PWD, SHLVL and _ are set by this stub's own shell, not by its caller.
env | grep -v -e '^PWD=' -e '^SHLVL=' -e '^_=' >"$calls/$tool.$n.env"
# The parser has a separate reply even when a test simulates an unavailable image or container.
case "$tool $*" in
  'docker compose '*' config --environment') [ ! -x "$calls/parser.reply" ] || exec "$calls/parser.reply" "$@" ;;
esac
[ ! -x "$calls/$tool.reply" ] || exec "$calls/$tool.reply" "$@"
[ "$tool" = ssh ] || exit 0
while [ $# -gt 0 ] && [ "$1" != -- ]; do shift; done
shift 2 || exit 255
exec env -i PATH="$PATH" HOME="$HOME" sh -c "$*"
