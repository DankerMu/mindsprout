## 1. Read notebook_path in the write-time naming hook

Risk packs:

- Config / project setup — selected: the PreToolUse payload parsing; covered by every case of 1.1 in both modes.
- Legacy compatibility — selected: `file_path` payloads judged as before; covered by the `file_path` cases of 1.1 in both modes.
- Error handling — selected: a payload with no path key still exits 0 (the existing allow on no path); covered by the no-path case of 1.1.
- Release / dependency compatibility — selected: the hook must keep working with no jq and under bash 3.2 and BSD sed; covered by the no-jq mode of 1.1 and the bash 3.2 run of 1.2.
- Schema / field names — not selected: the payload's field names are Claude Code's, read not defined here; `notebook_path` is the name the sibling hooks already read.
- Not selected: Public API (the hook's exit codes and messages are unchanged), File IO, Auth, Concurrency, Resource limits, Docs.

- [x] 1.1 Add payload-level guardrail cases first. Each pipes a PreToolUse JSON into `bash "$repo_root/.claude/hooks/pre-write-naming.sh"` with `CLAUDE_PROJECT_DIR="$repo_root"` (the suite runs in the `$wt` worktree, so a relative hook path would test the committed hook). Payload paths are repo-relative (a `$repo_root/…` absolute path would be outside `$wt` and exit 0). Two modes:
  - jq mode: the normal PATH. Precondition: `command -v jq` succeeds, else the jq mode is reported as skipped explicitly.
  - no-jq mode: `env PATH="$nojq" bash "$repo_root/.claude/hooks/pre-write-naming.sh"`, where `$nojq` is a directory under `$tmp` holding only symlinks to `bash cat sed head dirname grep git`, each resolved with `command -v` at run time (so the bash 3.2 run still links `/bin/bash`). Precondition: `env PATH="$nojq" bash -c 'command -v jq'` fails, else the suite FAILs.
    Cases, in both modes:
  - `{"tool_name":"Write","tool_input":{"file_path":"src/foo_v2.ts"}}` → exit 2, `naming violation (write-time)`;
  - `{"tool_name":"NotebookEdit","tool_input":{"notebook_path":"src/foo_v2.ipynb"}}` → exit 2, same reason;
  - `{"tool_name":"NotebookEdit","tool_input":{"notebook_path":"wip/x.ipynb"}}` → exit 2, same reason;
  - `file_path` `src/clean.ts` and `notebook_path` `src/clean.ipynb` → exit 0;
  - `{"tool_name":"Write","tool_input":{}}` → exit 0.
  - Red on the unchanged hook: the two rejecting `notebook_path` cases FAIL (exit 0) in both modes; every other case passes.
- [x] 1.2 Read `notebook_path` in the jq branch (`.tool_input.file_path // .tool_input.notebook_path // empty`) and in the sed fallback (`sed -E`, either key). Verify: `pnpm test:guardrails` exits 0 with every case passing; the same suite under bash 3.2 (a scratch dir with a `bash` symlink to `/bin/bash` first in PATH, `PATH="<dir>:$PATH" /bin/bash scripts/test-guardrails.sh`) exits 0; `pnpm fmt:check` passes.
