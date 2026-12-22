#!/usr/bin/env bash
# .claude/hooks/pre-write-naming.sh — write-time naming guard for Claude Code.
# Catches _v2 files at write time, before commit time. Delegates the actual
# check to .git-hooks/check-naming.sh so there is exactly one regex source.
set -u
payload="$(cat)"
if command -v jq >/dev/null 2>&1; then
  file_path="$(printf '%s' "$payload" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')"
else
  # Dependency-free fallback: on the first line holding a "file_path" or "notebook_path" key
  # (NotebookEdit sends the latter), the value of the last such key (the leading .* is greedy).
  file_path="$(printf '%s' "$payload" \
    | sed -nE 's/.*"(file|notebook)_path"[[:space:]]*:[[:space:]]*"([^"]*)".*/\2/p' | head -n 1)"
fi
[ -z "$file_path" ] && exit 0
root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
exec bash "$root/.git-hooks/check-naming.sh" "$file_path"
