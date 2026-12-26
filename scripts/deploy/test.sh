#!/usr/bin/env bash
# scripts/deploy/test.sh: pnpm test:deploy (design D14). Runs each test_* of the *.test.sh files beside it
# in a subshell in its own temporary directory $T. $HB is a PATH of core utilities and stub.sh as docker,
# curl and ssh, without node, pnpm and git; the stubs record calls in $CALLS. $TARGET is a deployment
# directory whose bundle/ is the tree's deploy/bundle/. $T/host holds this machine's git, node, mv, shasum
# and tar, which only run_host puts in the PATH, before $HB, so that a test's stand-in there is the one
# found. Nothing is written outside the run's directory.
set -u
# A forked Homebrew bash can crash restoring an unset locale after LC_ALL=C cmd.
# Set a fallback before the first fork. Use CLEAN_ENV for fresh shells, including
# terminal tests, and pass explicit locale overrides after the default.
export LANG=${LANG:-C}
CLEAN_ENV=(/usr/bin/env -i LANG=C)
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
ROOT=$(mktemp -d "${TMPDIR:-/tmp}/test-deploy.XXXXXX") && ROOT=$(cd "$ROOT" && pwd -P) || exit 1
trap 'rm -rf "$ROOT"' EXIT
TOOLS="awk bash cat chmod cmp cp cut date dd dirname env grep head ln ls mkdir mktemp mv od rm sed sh sha256sum sort stty tail tr wc"
WRAPPER=$REPO/scripts/deploy/wrapper.sh

# run [NAME=value]... CMD...: CMD with the harness PATH, home, temporary directory and locale. Sets rc.
run() { "${CLEAN_ENV[@]}" PATH="$HB" HOME="$T/home" TMPDIR="$T" "$@" >"$T/out" 2>"$T/err"; rc=$?; }
# run_host [NAME=value]... CMD...: run with $T/host before the harness PATH, for the commands of the
# development machine (pnpm deploy:build, the environment check's build); $T/host holds no stub's name.
run_host() { HB="$T/host:$HB" run "$@"; }
# run_err HOW [NAME=value]... CMD...: run with CMD's stderr open (HOW empty), closed (closed), or a pipe
# with no reader (broken), so that every write to it raises SIGPIPE. The FIFO's write end is opened while
# a read-write descriptor on it is open, which then closes: no open waits on another process.
# In closed and broken modes $T/err captures only the outer sh's own stderr. Check the command's
# diagnostics in open mode. Its status, stdout and side effects remain observable in every mode.
run_err() {
  local how=$1 && shift
  case $how in
    closed) run sh -c 'exec env "$@" 2>&-' _ "$@" ;;
    broken) rm -f "$T/fifo" && mkfifo "$T/fifo" && exec 9<>"$T/fifo" 8>"$T/fifo" 9>&- &&
      ! (trap '' PIPE && printf x) >&8 2>/dev/null || fail "no broken pipe"
      run sh -c 'exec env "$@" 2>&8 8>&-' _ "$@" && exec 8>&- && rm "$T/fifo" ;;
    *) run "$@" ;;
  esac
}
# Bash 3.2 can retry a failed diagnostic on stdout if the caller ignores SIGPIPE.
# Exercise the system bash on macOS even when PATH selects a newer bash.
quiet_dev_refusal() {
  local shell how
  for shell in bash /bin/bash; do
    [ "$shell" = bash ] || [ -x "$shell" ] || continue
    for how in broken closed; do
      HB="$T/host:$HB" run_err "$how" sh -c 'trap "" PIPE; exec "$@"' _ "$shell" "$@"
      same "$rc" 1 "$shell $1 with stderr $how: exit status"
      [ ! -s "$T/out" ] || fail "$shell $1 with stderr $how: stdout not empty: $(cat "$T/out")"
    done
  done
}
fail() { printf '%s\n' "$*" && exit 1; }
same() { [ "$1" = "$2" ] || fail "$3: expected [$2], got [$1]"; }
has() { grep -qF -- "$2" "$1" || fail "$1 lacks [$2]"; }
lacks() { ! grep -rqF -- "$2" "$1" || fail "$1 holds [$2]"; }
calls() { find "$CALLS" -name "$1.*.args" | wc -l | tr -d ' '; }
# refused NAME: the last run exited non-zero with nothing on stdout and one line on stderr naming NAME.
refused() {
  [ "$rc" -ne 0 ] || fail "$1: exit 0, expected a refusal"
  [ ! -s "$T/out" ] || fail "$1: stdout not empty: $(cat "$T/out")"
  same "$(wc -l <"$T/err" | tr -d ' ')" 1 "$1: lines on stderr ($(cat "$T/err"))"
  has "$T/err" "$1"
}
target() { mkdir -p deploy && printf '%s\n' "$@" >deploy/target.conf; }
# Record ordinary tools' arguments, and unless args only, their environment too.
tool_recorder() {
  local t real
  mkdir "$T/real" && for t in "$HB"/*; do real=$(readlink "$t") && [ "${real##*/}" = stub.sh ] || ln -s "$real" "$T/real/${t##*/}"; done
  local env_line=
  [ "${1:-}" = args ] || env_line="'$(command -v env)' >>'$T/record.env'"
  printf '%s\n' '#!/bin/sh' "printf '%s\n' \"\$0\" \"\$@\" >>'$T/record.args'" "$env_line" \
    "exec '$T/real/'\"\${0##*/}\" \"\$@\"" >"$T/recorder" && chmod +x "$T/recorder" || fail "no recorder"
}
record_tools() { local t; for t in "$T"/real/*; do ln -sf "$T/recorder" "$HB/${t##*/}"; done; }
# recording_bundle: the staged ./deploy records its directory, arguments and environment, then exits 7.
recording_bundle() {
  printf '%s\n' '#!/bin/sh' "{ pwd; printf '%s\n' \"\$@\"; } >'$T/record.args'" "env >'$T/record.env'" \
    'echo recorded-out; echo recorded-err >&2; exit 7' >"$TARGET/bundle/deploy"
}

for f in "$REPO"/scripts/deploy/*.test.sh; do . "$f" || { echo "FAIL loading $f" && exit 1; }; done
pass=0 failed=0 HOST_GIT=$(command -v git) HOST_NODE=$(node -p process.execPath)
before=$(git -C "$REPO" status --porcelain --untracked-files=all)
for t in $(declare -F | awk '$3 ~ /^test_/ { print $3 }'); do
  T=$(mktemp -d "$ROOT/t.XXXXXX") HB=$T/bin CALLS=$T/calls TARGET="$T/deploy target"
  mkdir -p "$HB" "$CALLS" "$T/home" "$TARGET" "$T/host"
  ln -s "$HOST_GIT" "$T/host/git" && ln -s "$HOST_NODE" "$T/host/node"
  for tool in mv shasum tar; do ln -s "$(command -v "$tool")" "$T/host/$tool"; done
  for tool in $TOOLS; do ln -s "$(command -v "$tool")" "$HB/$tool"; done
  for tool in docker curl ssh; do ln -s "$REPO/scripts/deploy/stub.sh" "$HB/$tool"; done
  cp -R "$REPO/deploy/bundle" "$TARGET/bundle" 2>"$T/log"
  if (cd "$T" && "$t") >>"$T/log" 2>&1; then pass=$((pass + 1)) && echo "ok   $t"; else
    failed=$((failed + 1)) && echo "FAIL $t" && sed 's/^/     /' "$T/log"; fi
done
[ "$before" = "$(git -C "$REPO" status --porcelain --untracked-files=all)" ] ||
  { failed=$((failed + 1)) && echo "FAIL the run changed the working tree"; }
echo "$pass passed, $failed failed"
[ "$pass" -gt 0 ] && [ "$failed" -eq 0 ]
