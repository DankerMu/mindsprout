## Why

`.claude/hooks/pre-write-naming.sh` is registered on `Edit|Write|MultiEdit|NotebookEdit` (`.claude/settings.json`), but it reads only `.tool_input.file_path`: the jq branch (`:8`) and the dependency-free sed fallback (`:11-12`) alike. NotebookEdit sends the path as `notebook_path`. The hook then finds no path and exits 0 (`:14`), so a NotebookEdit of `src/foo_v2.ipynb` or `wip/x.ipynb` skips the write-time naming check (#895, reproduced on `main` `594954c`: exit 0, no output; the same paths as `file_path` exit 2). `worktree-guard.sh` and `instruction-guard.sh` on the same matcher already read `file_path`, `path` and `notebook_path`. Pre-commit (`.git-hooks/check-naming.sh`, `--diff-filter=AR`) still catches an added path when it is staged, so this is a missing layer, not a full bypass. No `.ipynb` is tracked today.

## What Changes

- The jq branch reads `.tool_input.file_path // .tool_input.notebook_path // empty`.
- The sed fallback matches either key with `sed -E` (`"(file|notebook)_path"`, BSD sed has no `\|`). Its existing greedy match is kept as it is (out of scope per #895); a payload carrying both keys is not a NotebookEdit or Edit shape and is not specified.
- `scripts/test-guardrails.sh` gains payload-level cases that pipe a PreToolUse JSON into `bash "$repo_root/.claude/hooks/pre-write-naming.sh"` with `CLAUDE_PROJECT_DIR="$repo_root"`, with jq on PATH and with a PATH that has no jq (the sed fallback).
- `.git-hooks/check-naming.sh` is unchanged.

## Fixture

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent (issue-scribe issue, S, p3). Two expanded triggers are touched and overridden: "parser/reader" (the wrapper reads one more key from the PreToolUse payload; no format is produced or changed) and "legacy compatibility" (every `file_path` payload keeps its behaviour, pinned by cases). The shared check `.git-hooks/check-naming.sh` is unchanged, and neither changed file is on the Critical Paths table
Blast radius: NotebookEdit writes skip the write-time naming guard (pre-commit still catches added paths)
Selected risk packs: see tasks.md
Evidence floor: new payload cases red on the unchanged hook (the rejecting notebook_path cases exit 0), green after, in the jq mode and the no-jq mode; pnpm test:guardrails passes under the PATH bash and /bin/bash 3.2
```

- `design.md` is omitted (compact).
- Must preserve:
  - a `file_path` payload is judged exactly as before, in both branches;
  - a payload with no path key exits 0;
  - the hook keeps its "jq if present, else a dependency-free sed" design (no python3);
  - every existing guardrail case passes.
- AGENTS.md asks for `pnpm test:guardrails` evidence when hooks change; `.claude/hooks/` is read as covered.

## Impact

- `.claude/hooks/pre-write-naming.sh`, `scripts/test-guardrails.sh`.
- Out of scope: a Codex-side write-time hook.
