## 1. Fail closed on a regex that does not compile

- [ ] 1.1 Add the guardrail cases first and show they fail on the unchanged hook (each exits 0 there, the staged one printing `staged paths conform.`). Each runs `bash .git-hooks/check-naming.sh` in a temporary repo whose `constraints.yaml` has one edited line, and expects `--rc 2`, the exact `--line` below, and `--absent` `FORBIDDEN_SUFFIX_RE source:` and `SCRATCH_DIR_RE source:`:
  - first `forbidden_suffixes` pattern replaced by `- "(_v[0-9]+$"`, write-time `foo_v2.ts` and staged with a staged `foo_v2.ts`. Line: `check-naming.sh: invalid FORBIDDEN_SUFFIX_RE: ((_v[0-9]+|(V[0-9]+|New|Old|Legacy|Deprecated|Backup))(\.|/|$)`;
  - first pattern replaced by `- "(_v[0-9]+ #x)$"`, write-time `foo_v2.ts`. The inline-comment strip of #887 cuts it to `(_v[0-9]+` (the known limit of #884, pinned here by a comment), so the line is the same as above;
  - `scratchpad_directories.paths: ["(tmp", "wip"]`, write-time `wip/x.ts`. Line: `check-naming.sh: invalid SCRATCH_DIR_RE: (^|/)((tmp|wip)(/|$)`. `wip` is in the list so that, on the unchanged hook, exit 0 can only come from the failed compile.
- [ ] 1.2 After loading and before printing the `source:` lines, test-compile `FORBIDDEN_SUFFIX_RE` and `SCRATCH_DIR_RE` with bash `=~` (`rc=0; [[ "" =~ $RE ]] || rc=$?`); on `rc` 2 print the `invalid … RE: <re>` line on stderr and exit 2. Verify:
  - `pnpm test:guardrails` (the PATH `bash`, 5.x here) exits 0 with every case passing;
  - the same suite under bash 3.2: a scratch directory holding a `bash` symlink to `/bin/bash`, then `PATH="<dir>:$PATH" /bin/bash scripts/test-guardrails.sh` exits 0, with `bash --version` recorded; the red run of 1.1 is also recorded under both;
  - `pnpm fmt:check` passes.
