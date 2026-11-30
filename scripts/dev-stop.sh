#!/usr/bin/env bash
# scripts/dev-stop.sh — stop the dev server and its forked workers via process group.
# Only a live pid greater than 1 that leads its own group is ours (#336): dev-bg.sh starts the
# server under `set -m`, so it always leads its group. Any other pidfile (dead, non-numeric, 1 or
# lower where `kill -- -1` signals every process we own, or alive but not a group leader) is
# removed without signalling.
set -euo pipefail
if [ -f .run/dev.pid ]; then
  pid="$(cat .run/dev.pid)"
  pgid="$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')" || pgid=""
  if [[ "$pid" =~ ^[0-9]+$ ]] && [ "$pid" -gt 1 ] && [ "$pgid" = "$pid" ]; then
    kill -- "-$pid" 2>/dev/null || true
    echo "dev server stopped"
  else
    echo "ignoring stale pidfile: no live dev:bg process group"
  fi
  rm -f .run/dev.pid
else
  echo "no pidfile — dev server not running (or started outside dev:bg)"
fi
