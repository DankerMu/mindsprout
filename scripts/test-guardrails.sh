#!/usr/bin/env bash
# scripts/test-guardrails.sh — proves each wired guard actually rejects what it
# claims to reject. Creates one violation per guard in a throwaway worktree and
# asserts the guard EXITS NON-ZERO and names the reason. Exit 126/127 (missing tool,
# non-executable hook) counts as FAIL — "not runnable" is phantom enforcement, not rejection.
# Every process a fixture starts is reaped here, and a leftover one is a FAIL.
set -u

repo_root="$(git rev-parse --show-toplevel)" || exit 1
tmp="$(mktemp -d "${TMPDIR:-/tmp}/guardrails.XXXXXX")" || exit 1
tmp="$(cd "$tmp" && pwd -P)" || exit 1
wt="$tmp/wt"
mkdir -p "$tmp/pids" "$tmp/logs" "$tmp/bin"

spawn_fixture() {
  name="$1"
  shift
  if [ -e "$tmp/pids/$name" ]; then
    echo "FATAL: fixture \"$name\" started twice — pid records are per fixture" >&2
    exit 1
  fi
  ( set -m; "$@" </dev/null >"$tmp/logs/$name.log" 2>&1 & echo "$!" > "$tmp/pids/$name" )
}

fixture_groups_alive() {
  for f in "$tmp"/pids/*; do
    [ -f "$f" ] && kill -0 -- "-$(cat "$f")" 2>/dev/null && return 0
  done
  return 1
}

reap_fixtures() {
  for f in "$tmp"/pids/*; do
    [ -f "$f" ] && kill -TERM -- "-$(cat "$f")" 2>/dev/null
  done
  i=0
  while fixture_groups_alive && [ "$i" -lt 50 ]; do
    sleep 0.1
    i=$((i + 1))
  done
  for f in "$tmp"/pids/*; do
    [ -f "$f" ] && kill -KILL -- "-$(cat "$f")" 2>/dev/null
  done
  return 0
}

fixture_strays() {
  ps -A -ww -o pid= -o args= | FIXTURE_ROOT="$tmp" awk 'index($0, ENVIRON["FIXTURE_ROOT"])'
}

kill_strays() {
  kill -KILL $(printf '%s\n' "$1" | awk '{ print $1 }') 2>/dev/null
}

cleanup() {
  cd "$repo_root" || exit 1
  reap_fixtures
  strays=$(fixture_strays)
  [ -n "$strays" ] && kill_strays "$strays"
  rm -rf "$wt/node_modules"
  git worktree remove --force "$wt" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

git -C "$repo_root" worktree add --quiet --detach "$wt" || {
  echo "FATAL: could not create temp worktree (need at least one commit)" >&2
  exit 1
}
cd "$wt" || exit 1

pass=0
fail=0

# expect_reject [--rc <exit code>] [--line <exact output line>] [--absent <text>]... <name> <reason> <cmd...>
# --rc requires that exact exit code; --line also requires one output line to equal the text;
# every --absent requires its text to be missing.
expect_reject() {
  want_rc=""
  line=""
  absent_values=()
  while :; do
    case "$1" in
      --rc) want_rc="$2"; shift 2 ;;
      --line) line="$2"; shift 2 ;;
      --absent) absent_values+=("$2"); shift 2 ;;
      *) break ;;
    esac
  done
  name="$1"
  reason="$2"
  shift 2
  out=$("$@" 2>&1)
  rc=$?
  if [ "$rc" -eq 0 ]; then
    echo "FAIL  $name — guard ACCEPTED the violation (phantom enforcement)"
    fail=$((fail + 1))
  elif [ "$rc" -eq 126 ] || [ "$rc" -eq 127 ]; then
    echo "FAIL  $name — guard not runnable (exit $rc): missing tool or non-executable hook"
    fail=$((fail + 1))
  elif [ -n "$want_rc" ] && [ "$rc" -ne "$want_rc" ]; then
    echo "FAIL  $name — exited $rc, expected exit $want_rc:"
    printf '%s\n' "$out" | sed 's/^/        /'
    fail=$((fail + 1))
  elif ! printf '%s\n' "$out" | grep -qF -- "$reason"; then
    echo "FAIL  $name — exited $rc without naming \"$reason\" — crash, not rejection:"
    printf '%s\n' "$out" | sed 's/^/        /'
    fail=$((fail + 1))
  elif [ -n "$line" ] && ! printf '%s\n' "$out" | grep -qxF -- "$line"; then
    echo "FAIL  $name — exited $rc without the line \"$line\":"
    printf '%s\n' "$out" | sed 's/^/        /'
    fail=$((fail + 1))
  else
    for absent in ${absent_values[@]+"${absent_values[@]}"}; do
      if [ -n "$absent" ] && printf '%s\n' "$out" | grep -qF -- "$absent"; then
        echo "FAIL  $name — exited $rc but printed \"$absent\" (must abort before that):"
        printf '%s\n' "$out" | sed 's/^/        /'
        fail=$((fail + 1))
        return
      fi
    done
    echo "PASS  $name — guard rejected the violation and named it (exit $rc)"
    pass=$((pass + 1))
  fi
}

skip() {
  echo "SKIP  $1 — $2 (a skipped guard is a readiness gap, not a pass)"
}

# expect_accept [--what <accepted input>] [--line <exact output line>] <name> <cmd...>
# --what defaults to "the clean tree"; --line requires one output line to equal the text.
expect_accept() {
  what="the clean tree"
  line=""
  while :; do
    case "$1" in
      --what) what="$2"; shift 2 ;;
      --line) line="$2"; shift 2 ;;
      *) break ;;
    esac
  done
  name="$1"
  shift
  out=$("$@" 2>&1)
  rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "FAIL  $name — guard REJECTED $what (exit $rc; always-failing guard or broken setup):"
    printf '%s\n' "$out" | sed 's/^/        /'
    fail=$((fail + 1))
  elif [ -n "$line" ] && ! printf '%s\n' "$out" | grep -qxF -- "$line"; then
    echo "FAIL  $name — accepted $what without the line \"$line\":"
    printf '%s\n' "$out" | sed 's/^/        /'
    fail=$((fail + 1))
  else
    echo "PASS  $name — guard accepts $what"
    pass=$((pass + 1))
  fi
}

# 0. Clean-state baseline — every directly runnable guard must accept the untouched worktree.
expect_accept "naming guard (clean tree)" bash .git-hooks/check-naming.sh
expect_accept "secret guard (clean tree)" bash scripts/check-secrets.sh
expect_accept "test-pairing guard (clean tree)" bash scripts/check-test-pairing.sh
# Use the installed checker with the worktree's matching inventory, routes and tests.
expect_accept "docs gate (clean tree)" node "$repo_root/scripts/check-docs.mjs"
expect_accept "decisions gate (clean tree)" node scripts/check-decisions.mjs
expect_accept --what "offline image contract tests" "material image guard" \
  node --test "$repo_root/scripts/material-image.test.mjs"
expect_accept --what "the deterministic Changesets release contract" \
  "changesets release publication contract" \
  node --test "$repo_root/scripts/changesets-release.test.mjs"

# 1. Naming guard — forbidden suffix.
echo "guardrail self-test" > "foo_v2.ts"
git add "foo_v2.ts"
expect_reject "naming guard (foo_v2.ts)" "forbidden naming suffix" \
  bash .git-hooks/check-naming.sh
git reset --quiet -- "foo_v2.ts"
rm -f "foo_v2.ts"

# 2. Scratchpad guard — forbidden directory.
mkdir -p scratch
echo "guardrail self-test" > scratch/note.txt
git add scratch/note.txt
expect_reject "scratchpad guard (scratch/)" "scratchpad directory" \
  bash .git-hooks/check-naming.sh
git reset --quiet -- scratch/note.txt
rm -rf scratch

# 2a. Scratchpad exemption — only OpenSpec's fixed archive prefix is exempt (decision 0007).
# Like the diff guard, these cases run the hook under test from the repo root with the worktree
# as cwd, and the worktree reads the repo root's constraints.yaml for this section (restored at
# the end), so the uncommitted versions are the ones tested. Cases (i)–(l) use throwaway repos
# under $tmp with a copy of the hook and their own constraints.yaml (or none); the real one is
# only ever read.
naming_hook="$repo_root/.git-hooks/check-naming.sh"
cp "$repo_root/constraints.yaml" constraints.yaml
probe_staged() {
  mkdir -p "$(dirname "$1")" && echo "guardrail self-test" > "$1" && git add -- "$1"
}
drop_staged() {
  git reset --quiet -- "$1" && rm -f -- "$1"
}
in_dir() {
  (cd "$1" && shift && "$@")
}
naming_repo() {
  rm -rf "$1" && mkdir -p "$1/.git-hooks" && git -C "$1" init --quiet &&
    cp "$naming_hook" "$1/.git-hooks/check-naming.sh"
}
archive_ok="openspec/changes/archive/2026-01-01-probe/proposal.md"

probe_staged "$archive_ok"
expect_accept --what "$archive_ok" "scratchpad exemption (a) $archive_ok" bash "$naming_hook"
drop_staged "$archive_ok"

for c in "b src/archive/x.ts" "c archive/x.txt" "d openspec/changes/archive/2026-01-01-probe/tmp/x.md" \
  "f docs/openspec/changes/archive/x.md" "g openspec/archive/x.md"; do
  p="${c#* }"
  probe_staged "$p"
  expect_reject --line "  scratchpad directory:    $p" "scratchpad exemption (${c%% *}) $p" \
    "scratchpad directory" bash "$naming_hook"
  drop_staged "$p"
done

p="openspec/changes/archive/2026-01-01-probe/foo_v2.md"
probe_staged "$p"
expect_reject --line "  forbidden naming suffix: $p" --absent "scratchpad directory" \
  "scratchpad exemption (e) $p" "forbidden naming suffix" bash "$naming_hook"
drop_staged "$p"
rm -rf openspec/changes/archive/2026-01-01-probe src/archive archive docs/openspec openspec/archive
rmdir openspec/changes/archive 2>/dev/null

expect_accept --what "a repo-absolute exempt path" "scratchpad exemption (h) write-time \$wt/$archive_ok" \
  bash "$naming_hook" "$wt/$archive_ok"
expect_reject --line "naming violation (write-time): $wt/src/archive/x.ts — see AGENTS.md § Code Canonicality" \
  "scratchpad exemption (h) write-time \$wt/src/archive/x.ts" "naming violation (write-time)" \
  bash "$naming_hook" "$wt/src/archive/x.ts"

for entry in /abs/ no-slash; do
  naming_repo "$tmp/naming-invalid" &&
    sed "s|^    exempt_prefixes:.*\$|    exempt_prefixes: [\"$entry\"]|" "$repo_root/constraints.yaml" \
      > "$tmp/naming-invalid/constraints.yaml"
  expect_reject --line "check-naming.sh: invalid exempt prefix: $entry" --absent "scratchpad exempt prefixes:" \
    "scratchpad exemption (i) exempt_prefixes [\"$entry\"]" "invalid exempt prefix: $entry" \
    in_dir "$tmp/naming-invalid" bash .git-hooks/check-naming.sh src/clean.ts
done

naming_repo "$tmp/naming-nokey" &&
  grep -v '^    exempt_prefixes:' "$repo_root/constraints.yaml" > "$tmp/naming-nokey/constraints.yaml"
in_dir "$tmp/naming-nokey" probe_staged "$archive_ok"
expect_reject --line "  scratchpad directory:    $archive_ok" \
  "scratchpad exemption (j) constraints.yaml without exempt_prefixes" "scratchpad directory" \
  in_dir "$tmp/naming-nokey" bash .git-hooks/check-naming.sh

naming_repo "$tmp/naming-nofile"
expect_accept --what "$archive_ok without constraints.yaml" "scratchpad exemption (k) fallback $archive_ok" \
  in_dir "$tmp/naming-nofile" bash .git-hooks/check-naming.sh "$archive_ok"
expect_reject "scratchpad exemption (k) fallback src/archive/x.ts" "naming violation (write-time)" \
  in_dir "$tmp/naming-nofile" bash .git-hooks/check-naming.sh src/archive/x.ts

# (l) A trailing inline comment on a list line changes neither list (#859); each repo comments
# one line, so a case can only fail on its own list.
comment_repo() { # comment_repo <dir> <sed -E expression applied to constraints.yaml>
  naming_repo "$1" && sed -E "$2" "$repo_root/constraints.yaml" > "$1/constraints.yaml"
}
comment_repo "$tmp/naming-cpaths" 's/^(    paths:.*)$/\1 # comment/'
in_dir "$tmp/naming-cpaths" probe_staged wip/x
expect_reject --line "  scratchpad directory:    wip/x" "scratchpad exemption (l) commented paths: wip/x" \
  "scratchpad directory" in_dir "$tmp/naming-cpaths" bash .git-hooks/check-naming.sh
expect_accept --what "comment/x (a word of the comment)" "scratchpad exemption (l) commented paths: comment/x" \
  in_dir "$tmp/naming-cpaths" bash .git-hooks/check-naming.sh comment/x
comment_repo "$tmp/naming-cexempt" 's/^(    exempt_prefixes:.*)$/\1 # comment/'
expect_accept --what "$archive_ok" "scratchpad exemption (l) commented exempt_prefixes: $archive_ok" \
  in_dir "$tmp/naming-cexempt" bash .git-hooks/check-naming.sh "$archive_ok"
comment_repo "$tmp/naming-chash" 's/^    paths:.*$/    paths: ["#wip"] # comment/'
expect_reject "scratchpad exemption (l) a # inside a token is kept: #wip/x" "naming violation (write-time)" \
  in_dir "$tmp/naming-chash" bash .git-hooks/check-naming.sh "#wip/x"
# The same holds for the first forbidden_suffixes pattern line (#884). The fallback regex covers
# the same suffixes, so the write-time case also asserts the patterns came from constraints.yaml.
comment_repo "$tmp/naming-csuffix" 's/^(      - "\(_v.*)$/\1 # comment/'
expect_reject --line "check-naming.sh: FORBIDDEN_SUFFIX_RE source: constraints.yaml" \
  "forbidden suffix (l) commented pattern, write-time: foo_v2.ts" "naming violation (write-time)" \
  in_dir "$tmp/naming-csuffix" bash .git-hooks/check-naming.sh foo_v2.ts
in_dir "$tmp/naming-csuffix" probe_staged foo_v2.ts
expect_reject --line "  forbidden naming suffix: foo_v2.ts" "forbidden suffix (l) commented pattern, staged: foo_v2.ts" \
  "forbidden naming suffix" in_dir "$tmp/naming-csuffix" bash .git-hooks/check-naming.sh
expect_reject "forbidden suffix (l) uncommented pattern, write-time: fooV2.ts" "naming violation (write-time)" \
  in_dir "$tmp/naming-csuffix" bash .git-hooks/check-naming.sh fooV2.ts
comment_repo "$tmp/naming-csuffixhash" 's/^      - "\(_v.*$/      - "(_wip#x)$" # comment/'
expect_reject "forbidden suffix (l) a # inside a pattern is kept: a_wip#x.ts" "naming violation (write-time)" \
  in_dir "$tmp/naming-csuffixhash" bash .git-hooks/check-naming.sh "a_wip#x.ts"

# (m) A joined regex that does not compile fails closed before any source line (#888): bash `=~`
# returns 2 on a bad regex, which `if` reads as "no match", so every path was accepted.
invalid_re() { # invalid_re <dir> <name> <reason> <exact line> <args...>
  re_dir="$1" re_name="$2" re_reason="$3" re_line="$4"
  shift 4
  expect_reject --rc 2 --line "$re_line" --absent "FORBIDDEN_SUFFIX_RE source:" --absent "SCRATCH_DIR_RE source:" \
    "$re_name" "$re_reason" in_dir "$re_dir" bash .git-hooks/check-naming.sh "$@"
}
bad_suffix_line='check-naming.sh: invalid FORBIDDEN_SUFFIX_RE: ((_v[0-9]+|(V[0-9]+|New|Old|Legacy|Deprecated|Backup))(\.|/|$)'
comment_repo "$tmp/naming-badsuffix" 's/^      - "\(_v.*$/      - "(_v[0-9]+$"/'
invalid_re "$tmp/naming-badsuffix" "forbidden suffix (m) unbalanced pattern, write-time: foo_v2.ts" \
  "invalid FORBIDDEN_SUFFIX_RE" "$bad_suffix_line" foo_v2.ts
in_dir "$tmp/naming-badsuffix" probe_staged foo_v2.ts
invalid_re "$tmp/naming-badsuffix" "forbidden suffix (m) unbalanced pattern, staged: foo_v2.ts" \
  "invalid FORBIDDEN_SUFFIX_RE" "$bad_suffix_line"
# Whitespace before `#` inside the quotes is cut as an inline comment (#887; the known limit of
# #884), leaving `(_v[0-9]+`, so the line is the same as for the unbalanced pattern.
comment_repo "$tmp/naming-badsuffixhash" 's/^      - "\(_v.*$/      - "(_v[0-9]+ #x)$"/'
invalid_re "$tmp/naming-badsuffixhash" "forbidden suffix (m) pattern cut at ' #', write-time: foo_v2.ts" \
  "invalid FORBIDDEN_SUFFIX_RE" "$bad_suffix_line" foo_v2.ts
# `wip` is listed too, so an exit 0 on wip/x.ts can only come from the failed compile.
comment_repo "$tmp/naming-badscratch" 's/^    paths:.*$/    paths: ["(tmp", "wip"]/'
invalid_re "$tmp/naming-badscratch" "scratchpad (m) uncompilable paths entry, write-time: wip/x.ts" \
  "invalid SCRATCH_DIR_RE" 'check-naming.sh: invalid SCRATCH_DIR_RE: (^|/)((tmp|wip)(/|$)' wip/x.ts
rm -rf "$tmp/naming-invalid" "$tmp/naming-nokey" "$tmp/naming-nofile" "$tmp/naming-cpaths" "$tmp/naming-cexempt" \
  "$tmp/naming-chash" "$tmp/naming-csuffix" "$tmp/naming-csuffixhash" "$tmp/naming-badsuffix" \
  "$tmp/naming-badsuffixhash" "$tmp/naming-badscratch"

# 2b. Staged paths are judged by their real bytes (#61): without -z, git C-quotes a path that
# holds non-ASCII or control bytes, and the quoted form slips past both anchored regexes.
staged_case() { # staged_case <case> <label> <path> <reason> <exact output line>
  probe_staged "$3"
  expect_reject --line "$5" "naming staged ($1) $2" "$4" bash "$naming_hook"
  drop_staged "$3"
}
staged_case n1 "tmp/é.md" "tmp/é.md" "scratchpad directory" "  scratchpad directory:    tmp/é.md"
staged_case n2 "tmp/x<LF>y.md" "$(printf 'tmp/x\ny.md')" "scratchpad directory" \
  "  scratchpad directory:    tmp/x"
staged_case n3 "note_é_new" "note_é_new" "forbidden naming suffix" "  forbidden naming suffix: note_é_new"
staged_case n4 "docs é/Backup" "docs é/Backup" "forbidden naming suffix" \
  "  forbidden naming suffix: docs é/Backup"
p="openspec/changes/archive/2026-01-01-probe/说明.md"
probe_staged "$p"
# The accept only means something if the probe is really staged under its exact bytes.
expect_accept --what "$p staged" "naming staged (n5) probe is staged" \
  sh -c 'git diff --cached --name-only -z | tr "\0" "\n" | grep -qxF -- "$1"' sh "$p"
expect_accept --what "$p" "naming staged (n5) $p" bash "$naming_hook"
drop_staged "$p"
p="openspec/changes/archive/2026-01-01-probe/tmp/说明.md"
staged_case n6 "$p" "$p" "scratchpad directory" "  scratchpad directory:    $p"
rm -rf tmp "docs é" openspec/changes/archive/2026-01-01-probe
rmdir openspec/changes/archive 2>/dev/null

# 2c. Path mode judges an absolute path by where it physically is (#59, decision 0008): outside
# the worktree → accepted; inside, also through a symlink → the repo-relative verdict; a `..`
# segment never earns the outside verdict.
path_reject() { # path_reject <case> <label> <path argument>
  expect_reject --line "naming violation (write-time): $3 — see AGENTS.md § Code Canonicality" \
    "naming path mode ($1) $2" "naming violation (write-time)" bash "$naming_hook" "$3"
}
mkdir -p "$tmp/outside/scratch"
ln -s "$wt" "$tmp/wt-link"
ln -s "$wt/src" "$tmp/l"
expect_accept --what "a path outside the repository" \
  "naming path mode (p1) \$tmp/outside/scratch/notes_old.md" bash "$naming_hook" "$tmp/outside/scratch/notes_old.md"
expect_accept --what "a path outside the repository" \
  "naming path mode (p1) /tmp/scratch-probe/x_old.md" bash "$naming_hook" /tmp/scratch-probe/x_old.md
expect_accept --what "a non-existent path outside the repository" \
  "naming path mode (p2) /nonexistent-mindsprout-probe/notes_old.md" \
  bash "$naming_hook" /nonexistent-mindsprout-probe/notes_old.md
path_reject p3 "\$wt/scratch/x.md" "$wt/scratch/x.md"
path_reject p3 "\$wt/foo_v2.ts" "$wt/foo_v2.ts"
path_reject p4 "\$tmp/wt-link/scratch/x.md" "$tmp/wt-link/scratch/x.md"
expect_accept --what "an exempt path reached through a symlink" \
  "naming path mode (p4) \$tmp/wt-link/$archive_ok" bash "$naming_hook" "$tmp/wt-link/$archive_ok"
path_reject p5 "scratch/x.md" "scratch/x.md"
path_reject p5 "foo_v2.ts" "foo_v2.ts"
path_reject p6 "\$tmp/nope/../wt/foo_v2.ts" "$tmp/nope/../wt/foo_v2.ts"
path_reject p6 "\$tmp/nope/../wt/scratch/x.md" "$tmp/nope/../wt/scratch/x.md"
path_reject p6 "\$tmp/l/../foo_v2.ts (\$tmp/l -> \$wt/src)" "$tmp/l/../foo_v2.ts"
# p7: another spelling of the same directory (here case; also firmlinks, Unicode normalisation)
# must not read as outside. Needs a case-insensitive filesystem (default macOS APFS).
wt_upper="$(printf '%s' "$wt" | tr '[:lower:]' '[:upper:]')"
if [ "$wt_upper" != "$wt" ] && [ -d "$wt_upper" ] && [ "$wt_upper" -ef "$wt" ]; then
  path_reject p7 "\$WT/scratch/x.md (upper-cased \$wt)" "$wt_upper/scratch/x.md"
  path_reject p7 "\$WT/foo_v2.ts (upper-cased \$wt)" "$wt_upper/foo_v2.ts"
else
  skip "naming path mode (p7) upper-cased \$wt" "filesystem is case-sensitive, so no case alias of \$wt exists"
fi
rm -rf "$tmp/outside"
rm -f "$tmp/wt-link" "$tmp/l"

# 2d. CSS Modules under src/ are rejected at both enforcement points (m6 task 11.1, decision 0062).
# The rule is read from constraints.yaml `code_canonicality.css_modules`, else src/ + .module.css.
css_line() { printf '  CSS Module under src/:   %s' "$1"; }
css_source() { printf 'check-naming.sh: CSS_MODULE source:        %s' "$1"; }
for p in src/x.module.css src/components/editor/EditorView.module.css; do
  staged_case c1 "$p" "$p" "CSS Module under src/" "$(css_line "$p")"
done
expect_reject --rc 2 \
  --line "naming violation (write-time): $wt/src/components/x.module.css — see AGENTS.md § Code Canonicality" \
  "naming path mode (c2) \$wt/src/components/x.module.css" "naming violation (write-time)" \
  bash "$naming_hook" "$wt/src/components/x.module.css"
for p in docs/x.module.css e2e/fixtures/page.css docs/src/x.module.css; do
  probe_staged "$p"
  expect_accept --what "$p" "naming css (c3) staged $p" bash "$naming_hook"
  drop_staged "$p"
done
rm -rf docs/src
# src/app/globals.css is tracked in $wt, so stage it as an addition in a fresh repo instead.
css_repo="$tmp/naming-css"
naming_repo "$css_repo" && cp constraints.yaml "$css_repo/constraints.yaml"
in_dir "$css_repo" probe_staged src/app/globals.css
expect_accept --what "src/app/globals.css staged as an addition" "naming css (c4) probe is an added path" \
  sh -c 'git -C "$1" diff --cached --name-only --diff-filter=A | grep -qxF src/app/globals.css' sh "$css_repo"
expect_accept --what "src/app/globals.css" "naming css (c4) staged src/app/globals.css" \
  in_dir "$css_repo" bash .git-hooks/check-naming.sh
expect_accept --what "\$wt/src/app/globals.css" "naming css (c4) write-time \$wt/src/app/globals.css" \
  bash "$naming_hook" "$wt/src/app/globals.css"
in_dir "$css_repo" probe_staged docs/x.module.css
git -C "$css_repo" -c user.name=guardrails -c user.email=guardrails@example.invalid -c commit.gpgsign=false \
  commit --quiet -m "guardrail probe"
git -C "$css_repo" mv docs/x.module.css src/x.module.css
expect_accept --what "src/x.module.css staged as a rename" "naming css (c5) probe is a rename" \
  sh -c 'git -C "$1" diff --cached --name-only --diff-filter=R | grep -qxF src/x.module.css' sh "$css_repo"
expect_reject --line "$(css_line src/x.module.css)" "naming css (c5) git mv docs/x.module.css src/x.module.css" \
  "CSS Module under src/" in_dir "$css_repo" bash .git-hooks/check-naming.sh
css_rule="$tmp/naming-css-rule"
naming_repo "$css_rule" &&
  sed 's|^    suffix: ".module.css"$|    suffix: ".mod.css"|' constraints.yaml > "$css_rule/constraints.yaml"
expect_reject --rc 2 --line "naming violation (write-time): src/x.mod.css — see AGENTS.md § Code Canonicality" \
  "naming css (c6) declared suffix .mod.css rejects src/x.mod.css" "naming violation (write-time)" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh src/x.mod.css
expect_accept --what "src/x.module.css under a declared .mod.css suffix" \
  --line "$(css_source "constraints.yaml (src/*.mod.css)")" \
  "naming css (c6) declared suffix .mod.css accepts src/x.module.css" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh src/x.module.css
naming_repo "$css_rule" &&
  sed '/^  css_modules:/,/^    enforced_by:/d' constraints.yaml > "$css_rule/constraints.yaml"
expect_reject --rc 2 --line "$(css_source "fallback (src/*.module.css)")" \
  "naming css (c7) no css_modules entry falls back to src/x.module.css" "naming violation (write-time)" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh src/x.module.css
naming_repo "$css_rule" &&
  sed 's|^    suffix: ".module.css"$|    suffix: ""|' constraints.yaml > "$css_rule/constraints.yaml"
expect_accept --what "src/clean.ts under an empty declared suffix" \
  --line "$(css_source "fallback (src/*.module.css)")" \
  "naming css (c8) empty suffix falls back instead of rejecting all of src/" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh src/clean.ts
naming_repo "$css_rule" &&
  sed 's|^    root: "src/"$|    root: "app"|' constraints.yaml > "$css_rule/constraints.yaml"
expect_reject --rc 2 --line "$(css_source "constraints.yaml (app/*.module.css)")" \
  "naming css (c9) declared root app rejects app/x.module.css" "naming violation (write-time)" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh app/x.module.css
expect_accept --what "src/x.module.css under a declared app root" \
  "naming css (c9) declared root app accepts src/x.module.css" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh src/x.module.css
for root in /src/ ./src/ .; do
  naming_repo "$css_rule" &&
    sed "s|^    root: \"src/\"\$|    root: \"$root\"|" constraints.yaml > "$css_rule/constraints.yaml"
  expect_accept --what "the rewritten root line" "naming css (c10) probe declares root \"$root\"" \
    grep -qxF "    root: \"$root\"" "$css_rule/constraints.yaml"
  expect_reject --rc 2 --line "check-naming.sh: invalid css_modules root: $root" --absent "CSS_MODULE source:" \
    "naming css (c10) declared root $root is a config error" "invalid css_modules root: $root" \
    in_dir "$css_rule" bash .git-hooks/check-naming.sh src/x.module.css
done
naming_repo "$css_rule" &&
  sed 's|^    suffix: ".module.css"$|    suffix: ".module.css" # decision 0062|' constraints.yaml \
    > "$css_rule/constraints.yaml"
expect_accept --what "the rewritten suffix line" "naming css (c11) probe declares an inline comment" \
  grep -qxF '    suffix: ".module.css" # decision 0062' "$css_rule/constraints.yaml"
expect_reject --rc 2 --line "$(css_source "constraints.yaml (src/*.module.css)")" \
  "naming css (c11) suffix with an inline comment rejects src/x.module.css" "naming violation (write-time)" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh src/x.module.css
naming_repo "$css_rule" &&
  sed 's|^    suffix: ".module.css"$|    suffix: # pending|' constraints.yaml > "$css_rule/constraints.yaml"
expect_accept --what "the rewritten suffix line" "naming css (c12) probe declares a comment-only suffix" \
  grep -qxF '    suffix: # pending' "$css_rule/constraints.yaml"
expect_reject --rc 2 --line "$(css_source "fallback (src/*.module.css)")" \
  "naming css (c12) comment-only suffix falls back to src/x.module.css" "naming violation (write-time)" \
  in_dir "$css_rule" bash .git-hooks/check-naming.sh src/x.module.css
rm -rf "$css_repo" "$css_rule"
git checkout --quiet -- constraints.yaml

# 2e. The write-time hook reads the path of a PreToolUse payload: `file_path` (Edit, Write) or
# `notebook_path` (NotebookEdit), with jq and with its dependency-free sed fallback (#895). The hook
# under test runs from the repo root with the worktree as cwd; payload paths are repo-relative.
# The no-jq PATH holds only links to the tools the hook and check-naming.sh call.
write_hook="$repo_root/.claude/hooks/pre-write-naming.sh"
nojq="$tmp/nojq"
write_payload() { # write_payload <jq|no-jq> <payload>
  if [ "$1" = no-jq ]; then
    printf '%s' "$2" | env PATH="$nojq" CLAUDE_PROJECT_DIR="$repo_root" bash "$write_hook"
  else
    printf '%s' "$2" | CLAUDE_PROJECT_DIR="$repo_root" bash "$write_hook"
  fi
}
write_payload_cases() { # write_payload_cases <jq|no-jq>
  for c in "Write file_path src/foo_v2.ts" "NotebookEdit notebook_path src/foo_v2.ipynb" \
    "NotebookEdit notebook_path wip/x.ipynb"; do
    set -- "$1" $c
    expect_reject --rc 2 --line "naming violation (write-time): $4 — see AGENTS.md § Code Canonicality" \
      "write-time payload ($1) $3 $4" "naming violation (write-time)" \
      write_payload "$1" "{\"tool_name\":\"$2\",\"tool_input\":{\"$3\":\"$4\"}}"
  done
  for c in "Write file_path src/clean.ts" "NotebookEdit notebook_path src/clean.ipynb"; do
    set -- "$1" $c
    expect_accept --what "$4" "write-time payload ($1) $3 $4" \
      write_payload "$1" "{\"tool_name\":\"$2\",\"tool_input\":{\"$3\":\"$4\"}}"
  done
  expect_accept --what "a payload with no path key" "write-time payload ($1) no path key" \
    write_payload "$1" '{"tool_name":"Write","tool_input":{}}'
}
if command -v jq >/dev/null 2>&1; then
  write_payload_cases jq
else
  skip "write-time payload (jq)" "jq is not on PATH"
fi
mkdir -p "$nojq"
for tool in bash cat sed head dirname grep git; do
  tool_path="$(command -v "$tool")" && case "$tool_path" in /*) ln -s "$tool_path" "$nojq/$tool" ;; esac
done
expect_accept --what "a PATH without jq" "write-time payload (no-jq) PATH has every tool and no jq" \
  env PATH="$nojq" bash -c '! command -v jq && for t in cat sed head dirname grep git; do command -v "$t" || exit 1; done'
write_payload_cases no-jq
rm -rf "$nojq"

# 3. Secret guard — a credential-shaped token in a staged addition.
printf 'const key = "sk-ant-%s";\n' "$(printf 'x%.0s' $(seq 1 40))" > leak.ts
git add leak.ts
expect_reject "secret guard (sk-ant- token)" "possible secret" \
  bash scripts/check-secrets.sh
git reset --quiet -- leak.ts
rm -f leak.ts

# 4. TDD pairing guard — a new production file without its test.
mkdir -p src/shared
echo "export const orphan = 1;" > src/shared/orphan.ts
git add src/shared/orphan.ts
expect_reject "test-pairing guard (src/shared/orphan.ts)" "missing paired test" \
  bash scripts/check-test-pairing.sh
git reset --quiet -- src/shared/orphan.ts
rm -f src/shared/orphan.ts

# 5. Docs gate — a dead relative link.
printf '# Broken\n\nSee [missing](./does-not-exist.md).\n' > docs/guardrail-fixture.md
expect_reject "docs gate (dead link)" "dead link" \
  node "$repo_root/scripts/check-docs.mjs"
rm -f docs/guardrail-fixture.md
expect_accept --what "matching routes and the expected rejection of inventory drift" \
  "key-route inventory guard" node --test "$repo_root/scripts/check-key-routes.test.mjs"

# 6. Decisions gate — a record with an unknown kind.
mkdir -p decisions/proposed
printf -- '---\nid: 9999\ntitle: Fixture\nkind: vibes\nstatus: proposed\ndate: 2026-01-01\n---\n\n## Alternatives considered\n\n- none\n' > decisions/proposed/9999-fixture.md
expect_reject "decisions gate (unknown kind)" "unknown kind" \
  node scripts/check-decisions.mjs
rm -f decisions/proposed/9999-fixture.md

# 7. Boundaries guard — domain-is-pure admits zod (decision 0005) and nothing else;
# test files are exempt from it (decision 0006). no-framework-in-domain-or-application rejects
# next/react/react-dom/drizzle-orm/postgres/@supabase in domain/ and application/ (#37).
# depcruise reads the repo root's .dependency-cruiser.cjs, copied into the worktree for this
# section (restored at the end) so the uncommitted version is the one tested, and must resolve
# the probed packages. A symlink to the root node_modules would resolve to real paths
# outside the worktree (matching no rule path), so mirror only zod, react, vitest and postgres
# into the worktree, keeping pnpm's .pnpm/<pkg>@<ver>/node_modules/<pkg> layout when present.
mirror_package() {
  pkg="$1"
  nm="$(cd "$repo_root/node_modules" && pwd -P)" || return 1
  real="$(cd "$repo_root/node_modules/$pkg" && pwd -P)" || return 1
  rel="${real#"$nm"/}"
  if [ "$rel" = "$real" ]; then
    cp -R "$real" "$wt/node_modules/$pkg"
  else
    mkdir -p "$wt/node_modules/$(dirname "$rel")" &&
      cp -R "$real" "$wt/node_modules/$rel" &&
      ln -s "$rel" "$wt/node_modules/$pkg"
  fi
}
depcruise_bin="$repo_root/node_modules/.bin/depcruise"
mkdir -p "$wt/node_modules"
if [ ! -x "$depcruise_bin" ] || [ ! -f "$repo_root/.dependency-cruiser.cjs" ]; then
  skip "boundaries guard" "depcruise not installed at $depcruise_bin or no .dependency-cruiser.cjs"
elif ! mirror_package zod || ! mirror_package react || ! mirror_package vitest ||
  ! mirror_package postgres; then
  skip "boundaries guard" "could not mirror zod/react/vitest/postgres from $repo_root/node_modules"
else
  cp "$repo_root/.dependency-cruiser.cjs" .dependency-cruiser.cjs
  mkdir -p src/contexts/map/domain
  printf "import { z } from 'zod';\nexport const probe = z.string();\n" > src/contexts/map/domain/zod-probe.ts
  expect_accept "boundaries guard (zod in domain)" \
    "$depcruise_bin" src --config .dependency-cruiser.cjs
  printf "import { describe } from 'vitest';\nimport { z } from 'zod';\nexport const probe = z.string();\ndescribe;\n" \
    > src/contexts/map/domain/zod-probe.test.ts
  expect_accept "boundaries guard (test file in domain)" \
    "$depcruise_bin" src --config .dependency-cruiser.cjs
  printf "import 'react';\n" > src/contexts/map/domain/react-probe.ts
  expect_reject "boundaries guard (react in domain)" "domain-is-pure" \
    "$depcruise_bin" src --config .dependency-cruiser.cjs
  expect_reject "boundaries guard (b3) react in domain also names the framework rule" \
    "no-framework-in-domain-or-application" "$depcruise_bin" src --config .dependency-cruiser.cjs
  rm -f src/contexts/map/domain/zod-probe.ts src/contexts/map/domain/zod-probe.test.ts \
    src/contexts/map/domain/react-probe.ts
  mkdir -p src/contexts/map/application
  printf "import 'react';\n" > src/contexts/map/application/react-probe.ts
  expect_reject "boundaries guard (b1) react in application" "no-framework-in-domain-or-application" \
    "$depcruise_bin" src --config .dependency-cruiser.cjs
  rm -f src/contexts/map/application/react-probe.ts
  printf "import 'postgres';\n" > src/contexts/map/application/postgres-probe.ts
  expect_reject "boundaries guard (b2) postgres in application" "no-framework-in-domain-or-application" \
    "$depcruise_bin" src --config .dependency-cruiser.cjs
  rm -f src/contexts/map/application/postgres-probe.ts
  git checkout --quiet -- .dependency-cruiser.cjs
fi
rm -rf "$wt/node_modules"

# 7a. Duplicate-code gate — the working-tree package.json scripts.duplicate-code (read at runtime,
# not retyped) must load jscpd.json, so test files count as neither clones nor lines (#47); and
# jscpd.json's threshold, the only one that runs, must equal constraints.yaml
# anti_drift.duplicate_code_threshold_percent. The gate runs in throwaway dirs under $tmp,
# outside the worktree, each holding a copy of the working-tree jscpd.json.
dup_script=$(node -e 'process.stdout.write(require(process.argv[1]).scripts["duplicate-code"] || "")' \
  "$repo_root/package.json")
dup_clone() { # dup_clone <file> — writes one block far above jscpd's minimum clone size
  cat > "$1" <<'CLONE'
export function probeTotal(items: readonly number[]): number {
  let total = 0;
  for (const item of items) {
    if (item > 10) {
      total += item * 2;
    } else if (item > 5) {
      total += item + 3;
    } else {
      total -= item;
    }
  }
  const scaled = total * 7 + items.length;
  return scaled > 100 ? scaled - 100 : scaled + 100;
}
CLONE
}
dup_dir() { # dup_dir <dir> — a fresh dir with src/ and the working-tree jscpd.json
  rm -rf "$1" && mkdir -p "$1/src" && cp "$repo_root/jscpd.json" "$1/jscpd.json"
}
dup_run() { # dup_run <dir> — runs the working-tree duplicate-code script in <dir>
  (cd "$1" && PATH="$repo_root/node_modules/.bin:$PATH" sh -c "$dup_script")
}
# dup_parity <jscpd.json> <constraints.yaml> — the runtime threshold equals the canonical one.
dup_parity() {
  j=$(node -e 'const t = require(process.argv[1]).threshold; process.stdout.write(t === undefined ? "" : String(t))' \
    "$1") || return 1
  c=$(awk 'prev ~ /^  duplicate_code_threshold_percent:$/ && /^    value: / { print $2 } { prev = $0 }' "$2")
  if [ -z "$j" ] || [ -z "$c" ] || [ "$j" != "$c" ]; then
    echo "duplicate-code threshold drift: jscpd.json threshold '${j}' != constraints.yaml anti_drift.duplicate_code_threshold_percent '${c}'"
    return 1
  fi
}
if [ -z "$dup_script" ] || [ ! -x "$repo_root/node_modules/.bin/jscpd" ]; then
  skip "duplicate-code gate" "no scripts.duplicate-code in package.json or jscpd not installed"
else
  dup_dir "$tmp/dup-tests"
  dup_clone "$tmp/dup-tests/src/a.test.ts"
  dup_clone "$tmp/dup-tests/src/b.test.ts"
  printf 'export const probeName = "duplicate-code gate";\n' > "$tmp/dup-tests/src/probe.ts"
  expect_accept --what "a clone between two *.test.ts files" \
    "duplicate-code gate (d2) clone between test files" dup_run "$tmp/dup-tests"
  dup_dir "$tmp/dup-prod"
  dup_clone "$tmp/dup-prod/src/a.ts"
  dup_clone "$tmp/dup-prod/src/b.ts"
  expect_reject "duplicate-code gate (d3) clone between production files" "too many duplicates" \
    dup_run "$tmp/dup-prod"
  rm -rf "$tmp/dup-tests" "$tmp/dup-prod"
fi
expect_accept --what "the working-tree jscpd.json and constraints.yaml" \
  "duplicate-code gate (d4) threshold parity" dup_parity "$repo_root/jscpd.json" "$repo_root/constraints.yaml"
node -e 'const f = process.argv[1]; const c = require(f); c.threshold += 1;
  require("fs").writeFileSync(process.argv[2], JSON.stringify(c))' "$repo_root/jscpd.json" "$tmp/jscpd-drift.json"
expect_reject "duplicate-code gate (d4) mismatched jscpd.json threshold" "threshold drift" \
  dup_parity "$tmp/jscpd-drift.json" "$repo_root/constraints.yaml"
rm -f "$tmp/jscpd-drift.json"

# 8. Commit-message guard — non-conventional message (commitlint needs node_modules → run from repo root).
badmsg="$tmp/badmsg"
echo "bad message" > "$badmsg"
if [ -f "$repo_root/commitlint.config.cjs" ]; then
  expect_reject "commit-msg guard (\"bad message\")" "may not be empty" \
    sh -c "cd '$repo_root' && pnpm exec commitlint --edit '$badmsg'"
else
  skip "commit-msg guard" "no commitlint config found"
fi

# 9. PR diff size guard — counts the PR diff against constraints.yaml size_limits.max_pr_diff_lines,
# honours an exact diff-limit-exempt line in PR_LABELS, and fails closed when it cannot count.
# The guard runs from the repo root (the version under test) with the worktree as cwd, so it
# reads the worktree's git history and constraints.yaml. Fixture commits use plumbing only
# (write-tree + commit-tree + checkout), so no commit hook runs and none is bypassed; every case
# restores the worktree to $diff_base and leaves it clean.
diff_guard="$repo_root/scripts/check-diff-size.sh"
diff_base="$(git rev-parse HEAD)"
# fixture_lines <n> [<prefix>] — n numbered lines, each "<prefix><N>".
fixture_lines() {
  if ! (set -o pipefail; seq 1 "$1" | sed "s/^/${2:-diff guard fixture line }/"); then
    echo "FATAL: fixture_lines failed to generate $1 lines" >&2
    exit 1
  fi
}
commit_fixture() {
  git add -A -- "$@" &&
    fixture_tree=$(git write-tree) &&
    fixture_commit=$(GIT_AUTHOR_NAME=guardrails GIT_AUTHOR_EMAIL=guardrails@example.invalid \
      GIT_COMMITTER_NAME=guardrails GIT_COMMITTER_EMAIL=guardrails@example.invalid \
      git commit-tree -p HEAD -m "guardrail diff fixture" "$fixture_tree") &&
    git checkout --quiet --detach "$fixture_commit" || {
      echo "FATAL: could not commit fixture paths: $*" >&2
      exit 1
    }
}
# assert_fixture_delta <path> <added> <deleted> [<base>] — base defaults to $diff_base.
assert_fixture_delta() {
  local actual expected
  actual=$(git diff --numstat --no-renames --no-ext-diff "${4:-$diff_base}" HEAD -- ":(literal)$1") || {
    echo "FATAL: could not inspect committed fixture delta for $1" >&2
    exit 1
  }
  expected=$(printf '%s\t%s\t%s' "$2" "$3" "$1")
  if [ "$actual" != "$expected" ]; then
    echo "FATAL: committed fixture delta for $1 must be +$2/-$3; got: ${actual:-<no change>}" >&2
    exit 1
  fi
}
restore_fixture() {
  git checkout --quiet --detach "$diff_base" &&
    git checkout --quiet -- constraints.yaml || {
      echo "FATAL: could not restore fixture base $diff_base" >&2
      exit 1
    }
}

fixture_lines 401 > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
assert_fixture_delta diff-guard-fixture.txt 401 0
expect_reject --line "Changed lines (excluding lockfiles/snapshots/records): 401 (limit: 400)" \
  "diff guard (401 lines, no label)" "diff limit" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
expect_reject "diff guard (401 lines, near-miss label)" "diff limit" \
  env PR_LABELS=$'bug\nnot-diff-limit-exempt' bash "$diff_guard" "$diff_base"
expect_accept --what "an exempt PR" "diff guard (401 lines, diff-limit-exempt label)" \
  env PR_LABELS=$'bug\ndiff-limit-exempt' bash "$diff_guard" "$diff_base"
restore_fixture

fixture_lines 400 > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
assert_fixture_delta diff-guard-fixture.txt 400 0
expect_accept --what "a PR at the limit" "diff guard (exactly 400 lines, no label)" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

mkdir -p sub decisions
fixture_lines 401 > sub/pnpm-lock.yaml
fixture_lines 401 > x.lock
fixture_lines 401 > decisions/diff-guard-fixture.md
commit_fixture sub/pnpm-lock.yaml x.lock decisions/diff-guard-fixture.md
assert_fixture_delta sub/pnpm-lock.yaml 401 0
assert_fixture_delta x.lock 401 0
assert_fixture_delta decisions/diff-guard-fixture.md 401 0
expect_accept --what "excluded lockfiles and records" \
  "diff guard (401+ lines in sub/pnpm-lock.yaml, x.lock, decisions/)" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

fixture_lines 401 >> pnpm-lock.yaml
commit_fixture pnpm-lock.yaml
assert_fixture_delta pnpm-lock.yaml 401 0
expect_accept --what "an excluded root lockfile" \
  --line "Changed lines (excluding lockfiles/snapshots/records): 0 (limit: 400)" \
  "diff guard (root pnpm-lock.yaml, 401 appended lines)" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

fixture_lines 401 >> pnpm-lock.yaml
node -e 'const fs = require("node:fs");
  const text = fs.readFileSync("package.json", "utf8");
  fs.writeFileSync("package.json", text.replace(/^\{\n/, "{\n  \"diffGuardFixture\": true,\n"));'
commit_fixture pnpm-lock.yaml package.json
assert_fixture_delta pnpm-lock.yaml 401 0
assert_fixture_delta package.json 1 0
expect_accept --what "one manifest line paired with an excluded root lockfile" \
  --line "Changed lines (excluding lockfiles/snapshots/records): 1 (limit: 400)" \
  "diff guard (root pnpm-lock.yaml + package.json, 401 + 1 added lines)" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

for fixture_path in sub/pnpm-lock.yaml __snapshots__/fixture.txt sub/__snapshots__/fixture.txt \
  fixture.snapshot sub/fixture.snapshot; do
  mkdir -p "$(dirname "$fixture_path")"
  fixture_lines 401 > "$fixture_path"
  commit_fixture "$fixture_path"
  assert_fixture_delta "$fixture_path" 401 0
  expect_accept --what "an excluded generated file" \
    --line "Changed lines (excluding lockfiles/snapshots/records): 0 (limit: 400)" \
    "diff guard ($fixture_path, 401 added lines)" \
    env -u PR_LABELS bash "$diff_guard" "$diff_base"
  restore_fixture
done

for fixture_path in pnpm-lock.yaml.txt __snapshots__extra/fixture.txt fixture.snapshot.txt; do
  mkdir -p "$(dirname "$fixture_path")"
  fixture_lines 401 > "$fixture_path"
  commit_fixture "$fixture_path"
  assert_fixture_delta "$fixture_path" 401 0
  expect_reject --line "Changed lines (excluding lockfiles/snapshots/records): 401 (limit: 400)" \
    "diff guard (near-miss $fixture_path, 401 added lines)" "diff limit" \
    env -u PR_LABELS bash "$diff_guard" "$diff_base"
  if [ "$rc" -ne 1 ]; then
    echo "FAIL  diff guard (near-miss $fixture_path) — expected exit 1, got $rc"
    fail=$((fail + 1))
  fi
  restore_fixture
done

# Every added or deleted line counts like git diff --numstat (#332, decision 0041): lines whose
# content starts with "-" or "+", blank lines, the deleted side of a modification, and a rename's
# edit; a binary file counts 0. (D) and (R) commit an intermediate fixture first and use it as the
# guard's base; restore_fixture drops both commits.
fixture_lines 401 '- item ' > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
assert_fixture_delta diff-guard-fixture.txt 401 0
expect_reject --line "Changed lines (excluding lockfiles/snapshots/records): 401 (limit: 400)" \
  "diff guard (L401: 401 '- item' lines)" "diff limit" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

fixture_lines 400 '- item ' > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
assert_fixture_delta diff-guard-fixture.txt 400 0
expect_accept --what "a PR at the limit" \
  --line "Changed lines (excluding lockfiles/snapshots/records): 400 (limit: 400)" \
  "diff guard (L400: 400 '- item' lines)" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

fixture_lines 201 > "$tmp/diff-guard-b401.txt"
awk 'NR > 1 { print "" } { print }' "$tmp/diff-guard-b401.txt" > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
assert_fixture_delta diff-guard-fixture.txt 401 0
expect_reject --line "Changed lines (excluding lockfiles/snapshots/records): 401 (limit: 400)" \
  "diff guard (B401: 201 content + 200 blank lines)" "diff limit" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

fixture_lines 300 '- item ' > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
fixture_mid=$(git rev-parse HEAD)
fixture_lines 50 > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
assert_fixture_delta diff-guard-fixture.txt 50 300 "$fixture_mid"
expect_accept --what "a modification within the limit" \
  --line "Changed lines (excluding lockfiles/snapshots/records): 350 (limit: 400)" \
  "diff guard (D: 300 '- item' lines replaced by 50 lines, same path)" \
  env -u PR_LABELS bash "$diff_guard" "$fixture_mid"
restore_fixture

head -c 4096 /dev/urandom > diff-guard-fixture.bin
commit_fixture diff-guard-fixture.bin
assert_fixture_delta diff-guard-fixture.bin - -
expect_accept --what "a binary file" \
  --line "Changed lines (excluding lockfiles/snapshots/records): 0 (limit: 400)" \
  "diff guard (BIN: 4 KiB binary file)" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

fixture_lines 100 > diff-guard-fixture.txt
commit_fixture diff-guard-fixture.txt
fixture_mid=$(git rev-parse HEAD)
git mv diff-guard-fixture.txt diff-guard-renamed.txt
fixture_lines 5 'diff guard appended line ' >> diff-guard-renamed.txt
commit_fixture diff-guard-renamed.txt
fixture_rename=$(git diff --name-status -M "$fixture_mid" HEAD | cut -f1,2,3)
case "$fixture_rename" in
  R*$'\t'diff-guard-fixture.txt$'\t'diff-guard-renamed.txt) ;;
  *) echo "FATAL: rename fixture must be one R row; got: ${fixture_rename:-<no change>}" >&2; exit 1 ;;
esac
expect_accept --what "a rename with a small edit" \
  --line "Changed lines (excluding lockfiles/snapshots/records): 5 (limit: 400)" \
  "diff guard (R: renamed 100-line file + 5 appended lines)" \
  env -u PR_LABELS bash "$diff_guard" "$fixture_mid"
restore_fixture

missing_base="deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"
expect_reject --absent "Changed lines" "diff guard (unresolvable base)" "base ref '$missing_base'" \
  env -u PR_LABELS bash "$diff_guard" "$missing_base"

expect_reject "diff guard (no base argument)" "usage" \
  env -u PR_LABELS bash "$diff_guard"

awk 'prev ~ /^  max_pr_diff_lines:$/ && /^    value: / { $0 = "    value: unreadable" }
  { print; prev = $0 }' constraints.yaml > "$tmp/constraints.yaml" &&
  cat "$tmp/constraints.yaml" > constraints.yaml
expect_reject --absent "Changed lines" "diff guard (unreadable max_pr_diff_lines)" "max_pr_diff_lines" \
  env -u PR_LABELS bash "$diff_guard" "$diff_base"
restore_fixture

# A resolvable base with no merge base makes git diff itself fail; LC_ALL=C pins git's message.
unrelated_base=$(GIT_AUTHOR_NAME=guardrails GIT_AUTHOR_EMAIL=guardrails@example.invalid \
  GIT_COMMITTER_NAME=guardrails GIT_COMMITTER_EMAIL=guardrails@example.invalid \
  git commit-tree -m "guardrail unrelated base" "$(git rev-parse "HEAD^{tree}")")
expect_reject --absent "Changed lines" "diff guard (git diff fails: no merge base)" "no merge base" \
  env -u PR_LABELS LC_ALL=C bash "$diff_guard" "$unrelated_base"

if [ "$(git rev-parse HEAD)" != "$diff_base" ] || [ -n "$(git status --porcelain)" ]; then
  echo "FAIL  diff guard fixtures left the worktree off $diff_base or dirty:"
  git status --short | sed 's/^/        /'
  fail=$((fail + 1))
fi

# 9a. Lockfile guard — rejects a PR that changes pnpm-lock.yaml without package.json, honours an
# exact lockfile-refresh line in PR_LABELS, and fails closed when it cannot list the changed files
# (#49). Same harness as section 9: the repo root's script runs with the worktree as cwd, fixture
# commits use plumbing only, and every case restores the worktree to $diff_base.
lock_guard="$repo_root/scripts/check-lockfile-pairs.sh"
lock_msg="pnpm-lock.yaml changed but package.json did not."

echo "# lockfile guard fixture" >> pnpm-lock.yaml
commit_fixture pnpm-lock.yaml
expect_reject --line "::error::$lock_msg Lockfile-only changes are unreviewed dependency-resolution drift. Revert the lockfile, or add the 'lockfile-refresh' label with a justification." \
  "lockfile guard (l1: lockfile only, no label)" "lockfile-refresh" \
  env -u PR_LABELS bash "$lock_guard" "$diff_base"
expect_accept --what "an exempt lockfile-only PR" "lockfile guard (l2: lockfile only, lockfile-refresh label)" \
  env PR_LABELS=$'bug\nlockfile-refresh' bash "$lock_guard" "$diff_base"
expect_reject "lockfile guard (l3: lockfile only, near-miss label)" "$lock_msg" \
  env PR_LABELS=$'bug\nnot-lockfile-refresh' bash "$lock_guard" "$diff_base"
# A resolvable base with no merge base makes git diff itself fail; LC_ALL=C pins git's message.
# Labels are present but not exempt, so the label check must run and fall through to the diff.
expect_reject --absent "label present" "lockfile guard (l8: git diff fails: no merge base)" "no merge base" \
  env PR_LABELS=$'bug\nnot-lockfile-refresh' LC_ALL=C bash "$lock_guard" "$unrelated_base"
restore_fixture

echo "# lockfile guard fixture" >> pnpm-lock.yaml
echo "" >> package.json
commit_fixture pnpm-lock.yaml package.json
expect_accept --what "a lockfile change with its manifest" "lockfile guard (l4: lockfile + package.json)" \
  env -u PR_LABELS bash "$lock_guard" "$diff_base"
restore_fixture

echo "lockfile guard fixture" > lockfile-guard-fixture.txt
commit_fixture lockfile-guard-fixture.txt
expect_accept --what "a PR touching neither file" "lockfile guard (l5: neither changed)" \
  env -u PR_LABELS bash "$lock_guard" "$diff_base"
restore_fixture

expect_reject "lockfile guard (l6: unresolvable base)" "base ref '$missing_base'" \
  env -u PR_LABELS bash "$lock_guard" "$missing_base"

expect_reject "lockfile guard (l7: no base argument)" "usage: check-lockfile-pairs.sh <base-ref>" \
  env -u PR_LABELS bash "$lock_guard"

if [ "$(git rev-parse HEAD)" != "$diff_base" ] || [ -n "$(git status --porcelain)" ]; then
  echo "FAIL  lockfile guard fixtures left the worktree off $diff_base or dirty:"
  git status --short | sed 's/^/        /'
  fail=$((fail + 1))
fi

# 9b. Verification server forces the mock provider (decision 0039, design D7) and reports only a
# server it started (#333). The repo root's dev-bg.sh runs with stub pnpm and curl from $tmp/bin,
# each case in its own dir under $tmp so .run/ never lands in the worktree. The case dir's mode file
# selects the stubs: serve = pnpm records the AI_PROVIDER it sees and its own pid (server-pid; exec
# keeps it), creates the healthz marker and sleeps until stopped, while curl answers only while the
# marker exists; exit = pnpm logs a line and exits 1; block = pnpm only records, while curl waits
# (once .run/dev.pid exists) for that pid to die and then answers, so the health success always
# arrives after our child is dead. record is section 9c's mode. f5–f9 cover the stop paths (#336): a
# script signals a group only for a live pid > 1 that leads it. f7–f9 put a pid that must never be
# signalled (`1`, or a live non-leader) in the pidfile, so they run the scripts under shimmed
# (below), and only after f7-shim proves the shim reaches them. A lost guard then shows up, never as
# a SIGTERM broadcast, either as a kill the shim recorded (dev-stop.sh's guards) or as the printed
# `stopping the earlier dev:bg server` line: with dev-stop.sh guarding too, a lost dev-bg.sh guard
# sends no signal at all.
cat > "$tmp/bin/pnpm" <<'STUB'
#!/bin/sh
printf '%s\n' "${AI_PROVIDER-<unset>}" > provider-seen
case "$(cat mode)" in
  serve) echo "$$" > server-pid; : > healthz; exec sleep 60 ;;
  exit) echo "stub pnpm: exited before listening"; exit 1 ;;
  record)
    env | grep -E '^(AI_PROVIDER|AI_MODEL|ANTHROPIC_API_KEY|ANTHROPIC_BASE_URL|E2E_AI_LIVE)=' > ai-seen
    printf '%s\n' "${PROVIDER_KEY_ENCRYPTION_SECRET-}" > secret-seen
    exit 0 ;;
esac
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/bin/sh
if [ "$(cat mode)" = block ]; then
  [ -f .run/dev.pid ] || exit 7
  i=0
  while kill -0 "$(cat .run/dev.pid)" 2>/dev/null && [ "$i" -lt 50 ]; do
    sleep 0.1
    i=$((i + 1))
  done
  exit 0
fi
[ -f healthz ] || exit 7
STUB
chmod +x "$tmp/bin/pnpm" "$tmp/bin/curl"
foreign_msg="something else is serving :3000 (not started by dev:bg); stop it first"
# dev_bg <dir> <env args...> — runs the repo root's dev-bg.sh in <dir> with the stubs first on PATH.
dev_bg() {
  dir="$1"
  shift
  in_dir "$dir" env "$@" PATH="$tmp/bin:$PATH" bash "$repo_root/scripts/dev-bg.sh"
}
# stop_dev_bg <dir> — stops the server in <dir>/.run/dev.pid through dev-stop.sh and fails unless
# its process group is gone within 5 s. A surviving group is killed: an exec'd `sleep 60` no longer
# names $tmp, so fixture_strays cannot see it. Only a pid > 1 is stopped: this runs unshimmed, and
# `kill -KILL -- -1` (f7's pidfile left in place) would kill every process the user owns.
stop_dev_bg() {
  [ -f "$1/.run/dev.pid" ] || { echo "no .run/dev.pid to stop in $1"; return 1; }
  pid=$(cat "$1/.run/dev.pid")
  if ! [[ "$pid" =~ ^[0-9]+$ ]] || [ "$pid" -le 1 ]; then
    echo "refusing to stop .run/dev.pid \"$pid\" in $1: not a pid greater than 1"
    return 1
  fi
  in_dir "$1" bash "$repo_root/scripts/dev-stop.sh" >/dev/null
  i=0
  while kill -0 -- "-$pid" 2>/dev/null && [ "$i" -lt 50 ]; do
    sleep 0.1
    i=$((i + 1))
  done
  if kill -0 -- "-$pid" 2>/dev/null; then
    kill -KILL -- "-$pid" 2>/dev/null
    echo "the dev:bg process group $pid outlived dev-stop.sh by 5 s"
    return 1
  fi
}
# seen_mock <dir> — exits 0 only if the pnpm child recorded exactly mock; no record fails.
seen_mock() {
  seen=$(cat "$1/provider-seen" 2>/dev/null)
  echo "the pnpm child saw AI_PROVIDER=${seen:-<no record>}"
  [ "$seen" = "mock" ]
}
# dev_bg_sees_mock <dir> <env args...> — exits 0 only if dev-bg.sh exits 0, its server stops
# cleanly and its child recorded mock.
dev_bg_sees_mock() {
  printf 'serve\n' > "$1/mode"
  dev_bg "$@" || { echo "dev-bg.sh exited $?"; return 1; }
  stop_dev_bg "$1" || return 1
  seen_mock "$1"
}
# dev_bg_restarts <dir> <old pid> — exits 0 only if dev-bg.sh exits 0 having replaced the earlier
# server: its group is dead, .run/dev.pid names a new pid, and the new child recorded mock.
dev_bg_restarts() {
  dev_bg "$1" AI_PROVIDER=anthropic || { echo "dev-bg.sh exited $?"; return 1; }
  new=$(cat "$1/.run/dev.pid")
  old_alive=no
  kill -0 -- "-$2" 2>/dev/null && old_alive=yes
  stop_dev_bg "$1" || return 1
  [ "$old_alive" = no ] || { echo "the earlier server's group $2 is still alive"; return 1; }
  [ "$new" != "$2" ] || { echo ".run/dev.pid still names the earlier pid $2"; return 1; }
  seen_mock "$1"
}
# dev_bg_left <name> <dir> <file...> — FAIL for each file a rejected case must not leave behind,
# then stop any server a pidfile still names (a mutant that started one).
dev_bg_left() {
  name="$1"
  dir="$2"
  shift 2
  for f in "$@"; do
    if [ -e "$dir/$f" ]; then
      echo "FAIL  $name — left $f behind"
      fail=$((fail + 1))
    fi
  done
  if [ -f "$dir/.run/dev.pid" ]; then stop_dev_bg "$dir" >/dev/null; fi
}
# dev_stop <dir> — runs the repo root's dev-stop.sh in <dir> the way dev_bg runs dev-bg.sh.
dev_stop() {
  in_dir "$1" env PATH="$tmp/bin:$PATH" bash "$repo_root/scripts/dev-stop.sh"
}
# shimmed <kill log> <cmd...> — runs <cmd...> in a subshell with an exported bash function kill:
# `kill -0` passes through to the builtin (a check, no signal); every other call is appended to
# <kill log> and sends nothing. The shim exists only inside this subshell, so this shell's own kill
# (reap_fixtures, stop_dev_bg, the SIGKILLs below) stays real.
shimmed() {
  (
    KILL_LOG="$1"
    export KILL_LOG
    kill() {
      if [ "${1-}" = -0 ]; then
        builtin kill "$@"
        return
      fi
      printf 'kill %s\n' "$*" >> "$KILL_LOG"
    }
    export -f kill
    shift
    "$@"
  )
}
# no_kill <dir> — exits 0 only if the shim in <dir> recorded no signal.
no_kill() {
  [ ! -s "$1/kill-log" ] && return 0
  echo "the kill shim recorded:"
  cat "$1/kill-log"
  return 1
}
# spawn_non_leader <name> <dir> — spawns fixture <name>, whose leader $host backgrounds `sleep 60`
# and writes its pid $child to <dir>/child; exits 0 only if $child is alive in $host's group and does
# not lead it (anything else is a broken setup).
spawn_non_leader() {
  spawn_fixture "$1" sh -c "sleep 60 & echo \$! > '$2/child'; wait"
  host=$(cat "$tmp/pids/$1")
  i=0
  while [ ! -s "$2/child" ] && [ "$i" -lt 50 ]; do
    sleep 0.1
    i=$((i + 1))
  done
  child=$(cat "$2/child" 2>/dev/null)
  child_pgid=$(ps -o pgid= -p "${child:-0}" 2>/dev/null | tr -d ' ')
  [ -n "$child" ] && [ "$child" != "$host" ] && [ "$child_pgid" = "$host" ] && return 0
  echo "FAIL  $1 broken setup: child ${child:-<none>} has pgid ${child_pgid:-<none>}, host $host"
  fail=$((fail + 1))
  return 1
}
# reap_server <dir> — kills, from this unshimmed shell, the group of the serve stub recorded in
# <dir>/server-pid if that pid is numeric, > 1 and still leads its own group. A regressed dev-bg.sh
# can exit non-zero after start, or leave an empty or <= 1 pidfile that stop_dev_bg refuses; under
# the shim its EXIT trap's dev-stop.sh sends nothing, and an exec'd `sleep 60` is invisible to
# section 10.
reap_server() {
  [ -f "$1/server-pid" ] || return 0
  spid=$(cat "$1/server-pid")
  [[ "$spid" =~ ^[0-9]+$ ]] && [ "$spid" -gt 1 ] || return 0
  [ "$(ps -o pgid= -p "$spid" 2>/dev/null | tr -d ' ')" = "$spid" ] || return 0
  kill -KILL -- "-$spid" 2>/dev/null
  return 0
}
# dev_bg_spares <dir> <old pid> <host|-> <shim|real> — exits 0 only if dev-bg.sh (under shimmed for
# shim) exits 0 without stopping an earlier server, the shim recorded no signal, <host>'s group is
# alive, .run/dev.pid names a new pid and the new child recorded mock; then stops the new server.
# Whatever the outcome, any serve stub it started is reaped.
dev_bg_spares() {
  spares_checks "$@"
  spares_rc=$?
  reap_server "$1"
  return "$spares_rc"
}
spares_checks() {
  printf 'serve\n' > "$1/mode"
  if [ "$4" = shim ]; then
    bg_out=$(shimmed "$1/kill-log" dev_bg "$1" 2>&1)
  else
    bg_out=$(dev_bg "$1" 2>&1)
  fi
  bg_rc=$?
  printf '%s\n' "$bg_out"
  [ "$bg_rc" -eq 0 ] || { echo "dev-bg.sh exited $bg_rc"; return 1; }
  new=$(cat "$1/.run/dev.pid")
  host_alive=yes
  [ "$3" = - ] || kill -0 -- "-$3" 2>/dev/null || host_alive=no
  stop_dev_bg "$1" || return 1
  no_kill "$1" || return 1
  [ "$host_alive" = yes ] || { echo "the process group $3 was killed"; return 1; }
  # The sole bite for dev-bg.sh's own guards (f6 leader, f7 > 1): dev-stop.sh guards too, so a lost
  # dev-bg.sh guard sends no signal, and only this printed stop line shows it.
  if printf '%s\n' "$bg_out" | grep -qF "stopping the earlier dev:bg server"; then
    echo "dev-bg.sh stopped an earlier server for pidfile pid $2"
    return 1
  fi
  [ "$new" != "$2" ] || { echo ".run/dev.pid still names the earlier pid $2"; return 1; }
  seen_mock "$1"
}
# dev_stop_ignores <dir> [<host>] — exits 0 only if dev-stop.sh, under shimmed, exits 0, the shim
# recorded no signal, <host>'s group (if given) is alive and no .run/dev.pid is left.
dev_stop_ignores() {
  shimmed "$1/kill-log" dev_stop "$1" || { echo "dev-stop.sh exited $?"; return 1; }
  no_kill "$1" || return 1
  if [ -n "${2-}" ] && ! kill -0 -- "-$2" 2>/dev/null; then
    echo "the process group $2 is gone"
    return 1
  fi
  [ ! -e "$1/.run/dev.pid" ] || { echo "left .run/dev.pid behind"; return 1; }
}
# shim_reaches <dir> <leader> — exits 0 only if dev-stop.sh under shimmed, one bash level below the
# first as when dev-bg.sh runs it (so f7, f8 and f9 are all covered), recorded the group kill of the
# live leader named by the pidfile while that leader stays alive, and this shell's kill is still the
# builtin.
shim_reaches() {
  shimmed "$1/kill-log" in_dir "$1" env PATH="$tmp/bin:$PATH" bash -c 'bash "$1"' sh \
    "$repo_root/scripts/dev-stop.sh" || { echo "dev-stop.sh exited $?"; return 1; }
  grep -qxF -- "kill -- -$2" "$1/kill-log" || { echo "the shim recorded no kill -- -$2"; return 1; }
  kill -0 -- "-$2" 2>/dev/null || { echo "the leader $2 was really signalled"; return 1; }
  [ "$(type -t kill)" = builtin ] || { echo "the shim leaked into the guardrail shell"; return 1; }
}
mkdir -p "$tmp/dev-bg-m1" "$tmp/dev-bg-m2" \
  "$tmp/dev-bg-f1" "$tmp/dev-bg-f2/.run" "$tmp/dev-bg-f3" "$tmp/dev-bg-f4" \
  "$tmp/dev-bg-f5/.run" "$tmp/dev-bg-f6/.run" "$tmp/dev-bg-f7shim/.run" \
  "$tmp/dev-bg-f7/.run" "$tmp/dev-bg-f8/.run" "$tmp/dev-bg-f9/.run"
printf 'AI_PROVIDER=anthropic\n' > "$tmp/dev-bg-m2/.env"
expect_accept --what "a caller with AI_PROVIDER=anthropic" \
  "dev-bg mock forcing (m1) caller AI_PROVIDER=anthropic" \
  dev_bg_sees_mock "$tmp/dev-bg-m1" AI_PROVIDER=anthropic
expect_accept --what "an unset AI_PROVIDER with .env AI_PROVIDER=anthropic" \
  "dev-bg mock forcing (m2) unset AI_PROVIDER, .env AI_PROVIDER=anthropic" \
  dev_bg_sees_mock "$tmp/dev-bg-m2" -u AI_PROVIDER

printf 'serve\n' > "$tmp/dev-bg-f1/mode"
: > "$tmp/dev-bg-f1/healthz"
expect_reject --absent ready "dev-bg own server (f1) foreign server answers, no pidfile" \
  "$foreign_msg" dev_bg "$tmp/dev-bg-f1"
dev_bg_left "dev-bg own server (f1) pnpm dev must not start" "$tmp/dev-bg-f1" \
  provider-seen .run/dev.pid

printf 'serve\n' > "$tmp/dev-bg-f2/mode"
spawn_fixture f2-old sleep 60
f2_old=$(cat "$tmp/pids/f2-old")
printf '%s\n' "$f2_old" > "$tmp/dev-bg-f2/.run/dev.pid"
expect_accept --what "a live earlier dev:bg server, replaced" \
  "dev-bg own server (f2) earlier server is restarted, not reused" \
  dev_bg_restarts "$tmp/dev-bg-f2" "$f2_old"

printf 'exit\n' > "$tmp/dev-bg-f3/mode"
expect_reject --line "stub pnpm: exited before listening" \
  "dev-bg own server (f3) pnpm dev exits before ready" "dev server exited before ready" \
  dev_bg "$tmp/dev-bg-f3"
dev_bg_left "dev-bg own server (f3)" "$tmp/dev-bg-f3" .run/dev.pid

printf 'block\n' > "$tmp/dev-bg-f4/mode"
expect_reject --absent ready "dev-bg own server (f4) health answers, our child dead" \
  "$foreign_msg" dev_bg "$tmp/dev-bg-f4"
dev_bg_left "dev-bg own server (f4)" "$tmp/dev-bg-f4" .run/dev.pid

# f5: the earlier server ignores TERM and still answers after the 10 s wait. It never exits on its
# own, so the case SIGKILLs its group instead of leaving it for section 10.
printf 'serve\n' > "$tmp/dev-bg-f5/mode"
: > "$tmp/dev-bg-f5/healthz"
spawn_fixture f5-old sh -c 'trap "" TERM; sleep 60'
f5_old=$(cat "$tmp/pids/f5-old")
printf '%s\n' "$f5_old" > "$tmp/dev-bg-f5/.run/dev.pid"
expect_reject --absent ready "dev-bg own server (f5) earlier server ignores TERM, still answers" \
  "$foreign_msg" dev_bg "$tmp/dev-bg-f5"
dev_bg_left "dev-bg own server (f5) pnpm dev must not start" "$tmp/dev-bg-f5" \
  provider-seen .run/dev.pid
kill -KILL -- "-$f5_old" 2>/dev/null

if spawn_non_leader f6-host "$tmp/dev-bg-f6"; then
  printf '%s\n' "$child" > "$tmp/dev-bg-f6/.run/dev.pid"
  expect_accept --what "a pidfile naming a live pid that does not lead its group" \
    "dev-bg stop paths (f6) live non-leader pid is not signalled" \
    dev_bg_spares "$tmp/dev-bg-f6" "$child" "$host" real
fi

# f7-shim: the precondition for f7–f9. A pidfile pid that must never be signalled is used only if
# the shim provably reaches dev-stop.sh; otherwise f7–f9 FAIL unrun.
# Boundary: it proves the shim reaches `bash dev-stop.sh` one bash level down; a stop path that
# bypasses the function name (`/bin/kill`, `command kill`, `env -i`) is not covered.
spawn_fixture f7-shim-leader sleep 60
f7_leader=$(cat "$tmp/pids/f7-shim-leader")
printf '%s\n' "$f7_leader" > "$tmp/dev-bg-f7shim/.run/dev.pid"
fail_before_shim=$fail
expect_accept --what "a pidfile naming a live leader, under the kill shim" \
  "dev-bg stop paths (f7-shim) the kill shim reaches dev-stop.sh and sends nothing" \
  shim_reaches "$tmp/dev-bg-f7shim" "$f7_leader"
if [ "$fail" -ne "$fail_before_shim" ]; then
  for c in "f7 pidfile 1 in dev:bg" "f8 pidfile 1 in dev:stop" "f9 live non-leader in dev:stop"; do
    echo "FAIL  dev-bg stop paths ($c) not run: the kill shim does not reach the scripts (f7-shim)"
    fail=$((fail + 1))
  done
else
  printf '1\n' > "$tmp/dev-bg-f7/.run/dev.pid"
  expect_accept --what "a pidfile naming pid 1, under the kill shim" \
    "dev-bg stop paths (f7) pidfile 1 is never a dev:bg stop target" \
    dev_bg_spares "$tmp/dev-bg-f7" 1 - shim

  printf '1\n' > "$tmp/dev-bg-f8/.run/dev.pid"
  expect_accept --what "a pidfile naming pid 1, under the kill shim" \
    --line "ignoring stale pidfile: no live dev:bg process group" \
    "dev-bg stop paths (f8) pidfile 1 is never a dev:stop target" \
    dev_stop_ignores "$tmp/dev-bg-f8"

  if spawn_non_leader f9-host "$tmp/dev-bg-f9"; then
    printf '%s\n' "$child" > "$tmp/dev-bg-f9/.run/dev.pid"
    expect_accept --what "a pidfile naming a live pid that does not lead its group, under the kill shim" \
      --line "ignoring stale pidfile: no live dev:bg process group" \
      "dev-bg stop paths (f9) live non-leader pid is never a dev:stop target" \
      dev_stop_ignores "$tmp/dev-bg-f9" "$host"
    kill -KILL -- "-$host" 2>/dev/null
  fi
fi
rm -rf "$tmp"/dev-bg-*

# 9c. E2E live gating (decision 0039, design D10): only the starting process can switch live mode
# on, and every nonempty live mode is refused under the existing CI marker. The repo root's
# e2e-server.mjs runs in its own dir under $tmp with 9b's stub pnpm in record mode: it writes the
# child's AI variables to ai-seen, its encryption secret to the separate secret-seen, and exits 0.
# Each dir holds a sentinel fixture .env (never the owner's), and every case starts from env -i, so
# a caller's CI, AI_*, ANTHROPIC_* or DATABASE_URL cannot win over it. Comparing helpers print only
# fixed outcomes or whether a variable matches its sentinel, never a value.
# (f1)/(f2) prove collection through the real Playwright CLI: the live spec only, and only live;
# (f3)/(f4) prove `pnpm e2e` and `pnpm verify-ui` clear an inherited E2E_AI_LIVE=1.
live_refusal() {
  printf 'E2E_AI_LIVE=%s is refused under CI: live acceptance runs locally only (decision 0039)\n' "$1"
}
# e2e_server <dir> <env args...> — runs the repo root's e2e-server.mjs in <dir> from a clean env.
e2e_server() {
  dir="$1"
  shift
  printf 'record\n' > "$dir/mode"
  in_dir "$dir" env -i PATH="$tmp/bin:$PATH" HOME="$HOME" "$@" node "$repo_root/scripts/e2e-server.mjs"
}
# ai_seen <dir> <var=sentinel...> — exits 0 only if the child's record holds every exact pair.
ai_seen() {
  dir="$1"
  shift
  [ -f "$dir/ai-seen" ] || { echo "the pnpm child left no ai-seen record"; return 1; }
  differs=0
  for pair in "$@"; do
    if grep -qxF -- "$pair" "$dir/ai-seen"; then
      echo "${pair%%=*}: matches sentinel"
    else
      echo "${pair%%=*}: differs"
      differs=1
    fi
  done
  return "$differs"
}
# e2e_server_sees <dir> <var=sentinel...> -- <env args...> — exits 0 only if e2e-server.mjs exits 0
# and its child recorded every pair.
e2e_server_sees() {
  dir="$1"
  shift
  pairs=()
  while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do
    pairs+=("$1")
    shift
  done
  shift
  e2e_server "$dir" "$@" || { echo "e2e-server.mjs exited $?"; return 1; }
  ai_seen "$dir" "${pairs[@]}"
}
# default_secret_is_fixed <secret-seen path> — compares bytes with the independent fixed literal,
# including the recorder's newline, and never prints the recorded value.
default_secret_is_fixed() {
  if cmp -s "$1" "$tmp/e2e-default-secret"; then
    echo "PROVIDER_KEY_ENCRYPTION_SECRET: fixed default"
    return 0
  fi
  echo "PROVIDER_KEY_ENCRYPTION_SECRET: differs from fixed default"
  return 1
}
# e2e_server_default_secret <dir> <env args...> — default mode forces both mock and the fixed secret.
e2e_server_default_secret() {
  dir="$1"
  shift
  e2e_server_sees "$dir" AI_PROVIDER=mock -- "$@" || return 1
  default_secret_is_fixed "$dir/secret-seen"
}
# live_secrets_differ <first secret-seen path> <second secret-seen path> — accepts only file paths;
# validates canonical padded base64 for 32 bytes, rejects the fixed default and equality across runs.
live_secrets_differ() {
  node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const fixedDefault = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
    const readSecret = (path) => {
      let record;
      try {
        record = readFileSync(path, "utf8");
      } catch {
        console.log("secret record: missing or unreadable");
        return null;
      }
      if (!record.endsWith("\n")) {
        console.log("secret record: missing recorder newline");
        return null;
      }
      const encoded = record.slice(0, -1);
      const decoded = Buffer.from(encoded, "base64");
      if (decoded.length !== 32 || decoded.toString("base64") !== encoded) {
        console.log("secret record: not canonical padded-base64 for 32 bytes");
        return null;
      }
      if (encoded === fixedDefault) {
        console.log("secret record: default-mode value");
        return null;
      }
      return encoded;
    };
    const first = readSecret(process.argv[1]);
    const second = readSecret(process.argv[2]);
    if (first === null || second === null) process.exit(1);
    if (first === second) {
      console.log("live secrets: identical across runs");
      process.exit(1);
    }
    console.log("live secrets: valid, non-default, and different");
  ' "$1" "$2"
}
# playwright_live_flag <dir> <expected JSON> <env args...> — imports the repo root's
# playwright.config.ts in <dir> from a clean env and compares the JSON of the process.env.E2E_AI_LIVE
# the config pinned before loading .env, which every child inherits (stdout only: Node 22 may warn
# about type stripping on stderr).
playwright_live_flag() {
  dir="$1"
  want="$2"
  shift 2
  got=$(in_dir "$dir" env -i PATH="$tmp/bin:$PATH" HOME="$HOME" "$@" node --input-type=module -e "
    const { pathToFileURL } = await import('node:url');
    await import(pathToFileURL(process.argv[1]).href);
    console.log(JSON.stringify(process.env.E2E_AI_LIVE) ?? '<absent>');
  " "$repo_root/playwright.config.ts" 2>"$dir/import.err") || {
    echo "importing playwright.config.ts failed:"
    cat "$dir/import.err"
    return 1
  }
  echo "process.env.E2E_AI_LIVE is $got, want $want"
  [ "$got" = "$want" ]
}
# playwright_secrecy <dir> <expected JSON> <env args...> — imports the real config with fixture
# .env values and checks the two user-only controls without printing configuration values.
playwright_secrecy() {
  dir="$1"
  want="$2"
  shift 2
  got=$(in_dir "$dir" env -i PATH="$tmp/bin:$PATH" HOME="$HOME" "$@" node --input-type=module -e "
    const { pathToFileURL } = await import('node:url');
    const { default: config } = await import(pathToFileURL(process.argv[1]).href);
    const serverEnv = config.webServer?.env ?? {};
    console.log(JSON.stringify({
      noCopyPrompt: process.env.PLAYWRIGHT_NO_COPY_PROMPT ?? null,
      processLogLevel: process.env.LOG_LEVEL ?? null,
      serverLogLevel: serverEnv.LOG_LEVEL ?? null,
      pinsServerLogLevel: Object.hasOwn(serverEnv, 'LOG_LEVEL'),
    }));
  " "$repo_root/playwright.config.ts" 2>"$dir/import.err") || {
    echo "importing playwright.config.ts failed:"
    cat "$dir/import.err"
    return 1
  }
  [ "$got" = "$want" ] || { echo "user-live secrecy controls differ from the expected pins"; return 1; }
}
# playwright_list <dir> <env args...> — lists the tests the real Playwright CLI collects with the
# repo root's config, <dir> as cwd (so the config reads its fixture .env) and a clean env, into
# <dir>/list. It runs the CLI directly: 9b's stub pnpm is first on PATH. --list starts no webServer
# and runs no globalSetup.
playwright_list() {
  dir="$1"
  shift
  in_dir "$dir" env -i PATH="$tmp/bin:$PATH" HOME="$HOME" "$@" \
    node "$repo_root/node_modules/@playwright/test/cli.js" test --list \
    --config "$repo_root/playwright.config.ts" >"$dir/list" 2>&1 || {
    echo "playwright test --list exited $?:"
    cat "$dir/list"
    return 1
  }
}
# collects_default <dir> <env args...> — exits 0 only if the listing has smoke.spec.ts, neither
# live spec and no skipped tests (the CI zero-skip gate must never see a live spec).
collects_default() {
  playwright_list "$@" || return 1
  lists_default "$1"
}
lists_default() {
  grep -q '^  smoke\.spec\.ts:' "$1/list" || { echo "smoke.spec.ts is not collected"; return 1; }
  if grep -Eq '^  ai-live(-user-provider)?\.spec\.ts:' "$1/list"; then
    echo "a live spec is collected"
    return 1
  fi
  if grep -q '\[skipped\]' "$1/list"; then
    echo "a skipped test is collected"
    return 1
  fi
}
# script_collects_default <dir> <script> <inherited-mode> <args...> — runs the Playwright segment
# (after `&& `) of the repo root's package.json <script> under the inherited live mode, appending
# <args...> and --list, and exits 0 only if the listing is the default one.
script_collects_default() {
  dir="$1"
  segment=$(node -e 'const s = require(process.argv[1]).scripts[process.argv[2]];
    console.log(s.slice(s.indexOf("&& ") + 3))' "$repo_root/package.json" "$2") || return 1
  inherited_mode="$3"
  shift 3
  echo "segment: $segment"
  in_dir "$dir" env -i PATH="$repo_root/node_modules/.bin:$tmp/bin:$PATH" HOME="$HOME" \
    E2E_AI_LIVE="$inherited_mode" \
    sh -c "$segment \"\$@\"" sh "$@" --list --config "$repo_root/playwright.config.ts" \
    >"$dir/list" 2>&1 || { echo "the $segment segment exited $?:"; cat "$dir/list"; return 1; }
  lists_default "$dir"
}
# collects_live_only <dir> <spec-regex> <env args...> — exits 0 only if the listing totals one test
# in the named live spec (a live run must not bill any other spec).
collects_live_only() {
  dir="$1"
  spec="$2"
  shift 2
  playwright_list "$dir" "$@" || return 1
  grep -qxF 'Total: 1 test in 1 file' "$dir/list" || { grep '^Total:' "$dir/list"; return 1; }
  others=$(grep '^  ' "$dir/list" | grep -v "^  $spec")
  [ -z "$others" ] || { echo "other specs are collected:"; printf '%s\n' "$others"; return 1; }
}
fixture_ai=(AI_PROVIDER=anthropic AI_MODEL=fixture-model ANTHROPIC_API_KEY=fixture-dummy-key
  ANTHROPIC_BASE_URL=http://127.0.0.1:9)
printf '%s\n' 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' > "$tmp/e2e-default-secret"
for id in a a2 b c c1 c0 c3 c4 c5 d e1 e2 e3 f1 f2 f3 f4 f5 f6 f7 f8 p1 p2 s1 s2 u1 u2; do
  mkdir -p "$tmp/e2e-live-$id"
  case_ai=("${fixture_ai[@]}")
  if [ "$id" = u1 ]; then case_ai[0]=AI_PROVIDER=mock; fi
  printf '%s\n' "DATABASE_URL=postgres://app:fixture@127.0.0.1:9/app" \
    "MIGRATION_DATABASE_URL=postgres://owner:fixture@127.0.0.1:9/app" "${case_ai[@]}" \
    > "$tmp/e2e-live-$id/.env"
done
printf 'E2E_AI_LIVE=1\n' >> "$tmp/e2e-live-a/.env"
printf 'E2E_AI_LIVE=1\n' >> "$tmp/e2e-live-e1/.env"
printf 'E2E_AI_LIVE=1\n' >> "$tmp/e2e-live-f1/.env"
printf 'E2E_AI_LIVE=user\n' >> "$tmp/e2e-live-f5/.env"
for id in e1 e2 e3; do
  printf 'PLAYWRIGHT_NO_COPY_PROMPT=0\nLOG_LEVEL=debug\n' >> "$tmp/e2e-live-$id/.env"
done
printf 'PROVIDER_KEY_ENCRYPTION_SECRET=dotenv-secret-sentinel\n' >> "$tmp/e2e-live-s1/.env"
platform_fixture_secret=$(node -e 'process.stdout.write(Buffer.alloc(32, 1).toString("base64"))')
for id in p1 p2; do
  printf 'PROVIDER_KEY_ENCRYPTION_SECRET=%s\n' "$platform_fixture_secret" \
    >> "$tmp/e2e-live-$id/.env"
done

expect_accept --what "an unset E2E_AI_LIVE with .env E2E_AI_LIVE=1" \
  "e2e live gating (a) unset E2E_AI_LIVE, .env E2E_AI_LIVE=1 → mock" \
  e2e_server_sees "$tmp/e2e-live-a" AI_PROVIDER=mock --
expect_accept --what "E2E_AI_LIVE=0" "e2e live gating (a2) E2E_AI_LIVE=0 → mock" \
  e2e_server_sees "$tmp/e2e-live-a2" AI_PROVIDER=mock -- E2E_AI_LIVE=0
expect_accept --what "a .env encryption secret sentinel in default mode" \
  "e2e live gating (s1) default overrides the .env secret with fixed 32 zero bytes" \
  e2e_server_default_secret "$tmp/e2e-live-s1"
expect_accept --what "a process encryption secret sentinel in default mode" \
  "e2e live gating (s2) default overrides the process secret with fixed 32 zero bytes" \
  e2e_server_default_secret "$tmp/e2e-live-s2" \
  PROVIDER_KEY_ENCRYPTION_SECRET=process-secret-sentinel
expect_accept --what "E2E_AI_LIVE=1 without CI" \
  "e2e live gating (b) E2E_AI_LIVE=1, CI unset → fixture AI values" \
  e2e_server_sees "$tmp/e2e-live-b" "${fixture_ai[@]}" -- E2E_AI_LIVE=1

expect_reject --line "$(live_refusal 1)" "e2e live gating (c) E2E_AI_LIVE=1 CI=true" \
  "is refused under CI" e2e_server "$tmp/e2e-live-c" E2E_AI_LIVE=1 CI=true
dev_bg_left "e2e live gating (c) nothing may start" "$tmp/e2e-live-c" \
  ai-seen provider-seen secret-seen
expect_reject --line "$(live_refusal 1)" "e2e live gating (c1) E2E_AI_LIVE=1 CI=1" \
  "is refused under CI" e2e_server "$tmp/e2e-live-c1" E2E_AI_LIVE=1 CI=1
dev_bg_left "e2e live gating (c1) nothing may start" "$tmp/e2e-live-c1" \
  ai-seen provider-seen secret-seen
expect_reject --line "$(live_refusal user)" "e2e live gating (c4) E2E_AI_LIVE=user CI=true" \
  "is refused under CI" e2e_server "$tmp/e2e-live-c4" E2E_AI_LIVE=user CI=true
dev_bg_left "e2e live gating (c4) nothing may start" "$tmp/e2e-live-c4" \
  ai-seen provider-seen secret-seen
expect_reject --line "$(live_refusal 0)" "e2e live gating (c5) unrecognized E2E_AI_LIVE=0 CI=true" \
  "is refused under CI" e2e_server "$tmp/e2e-live-c5" E2E_AI_LIVE=0 CI=true
dev_bg_left "e2e live gating (c5) nothing may start" "$tmp/e2e-live-c5" \
  ai-seen provider-seen secret-seen

expect_accept --what "CI=true without E2E_AI_LIVE" "e2e live gating (c0) CI=true, no E2E_AI_LIVE → mock" \
  e2e_server_sees "$tmp/e2e-live-c0" AI_PROVIDER=mock -- CI=true
expect_accept --what "E2E_AI_LIVE=1 with CI=false" \
  "e2e live gating (c3) E2E_AI_LIVE=1 CI=false → anthropic" \
  e2e_server_sees "$tmp/e2e-live-c3" AI_PROVIDER=anthropic -- E2E_AI_LIVE=1 CI=false
expect_accept --what "E2E_AI_LIVE=1 with process AI_PROVIDER=mock over .env anthropic" \
  "e2e live gating (d) E2E_AI_LIVE=1, process AI_PROVIDER=mock wins over .env" \
  e2e_server_sees "$tmp/e2e-live-d" AI_PROVIDER=mock -- E2E_AI_LIVE=1 AI_PROVIDER=mock

expect_accept --what "the first platform live run with an inherited non-default secret" \
  "e2e live gating (p1) platform live first run preserves fixture AI values" \
  e2e_server_sees "$tmp/e2e-live-p1" "${fixture_ai[@]}" -- E2E_AI_LIVE=1
expect_accept --what "the second platform live run with the same inherited non-default secret" \
  "e2e live gating (p2) platform live second run preserves fixture AI values" \
  e2e_server_sees "$tmp/e2e-live-p2" "${fixture_ai[@]}" -- E2E_AI_LIVE=1
expect_accept --what "two platform live secret records" \
  "e2e live gating (p1/p2) platform secrets are canonical 32-byte, non-default, and different" \
  live_secrets_differ "$tmp/e2e-live-p1/secret-seen" "$tmp/e2e-live-p2/secret-seen"

expect_accept --what "user live mode with no process AI_PROVIDER and .env AI_PROVIDER=mock" \
  "e2e live gating (u1) .env cannot inject the mock; child AI_PROVIDER is present-empty" \
  e2e_server_sees "$tmp/e2e-live-u1" AI_PROVIDER= -- E2E_AI_LIVE=user
expect_accept --what "user live mode with process AI_PROVIDER=mock over .env anthropic" \
  "e2e live gating (u2) user live preserves the starting process mock provider" \
  e2e_server_sees "$tmp/e2e-live-u2" AI_PROVIDER=mock -- E2E_AI_LIVE=user AI_PROVIDER=mock
expect_accept --what "two user live secret records, including the process-mock rehearsal" \
  "e2e live gating (u1/u2) user secrets are canonical 32-byte, non-default, and different" \
  live_secrets_differ "$tmp/e2e-live-u1/secret-seen" "$tmp/e2e-live-u2/secret-seen"

expect_accept --what "an unset E2E_AI_LIVE with .env E2E_AI_LIVE=1" \
  "e2e live gating (e1) playwright config, .env E2E_AI_LIVE=1 → empty flag" \
  playwright_live_flag "$tmp/e2e-live-e1" '""'
expect_accept --what "process E2E_AI_LIVE=1" "e2e live gating (e2) playwright config, E2E_AI_LIVE=1 → 1" \
  playwright_live_flag "$tmp/e2e-live-e2" '"1"' E2E_AI_LIVE=1
expect_accept --what "process E2E_AI_LIVE=user" \
  "e2e live gating (e3) playwright config, E2E_AI_LIVE=user → user" \
  playwright_live_flag "$tmp/e2e-live-e3" '"user"' E2E_AI_LIVE=user
expect_accept --what "default mode without user-only secrecy pins" \
  "e2e live secrecy (e1) default preserves snapshot and log controls" \
  playwright_secrecy "$tmp/e2e-live-e1" \
  '{"noCopyPrompt":"0","processLogLevel":"debug","serverLogLevel":null,"pinsServerLogLevel":false}'
expect_accept --what "platform live mode without user-only secrecy pins" \
  "e2e live secrecy (e2) platform preserves snapshot and log controls" \
  playwright_secrecy "$tmp/e2e-live-e2" \
  '{"noCopyPrompt":"0","processLogLevel":"debug","serverLogLevel":null,"pinsServerLogLevel":false}' \
  E2E_AI_LIVE=1
expect_accept --what "user live mode with both secrecy pins over .env" \
  "e2e live secrecy (e3) user suppresses snapshots and info logs" \
  playwright_secrecy "$tmp/e2e-live-e3" \
  '{"noCopyPrompt":"1","processLogLevel":"debug","serverLogLevel":"warn","pinsServerLogLevel":true}' \
  E2E_AI_LIVE=user
expect_accept --what "an unset E2E_AI_LIVE with .env E2E_AI_LIVE=1" \
  "e2e live gating (f1) playwright --list, .env E2E_AI_LIVE=1 → no live spec" \
  collects_default "$tmp/e2e-live-f1"
expect_accept --what "process E2E_AI_LIVE=1" \
  "e2e live gating (f2) playwright --list, E2E_AI_LIVE=1 → only the platform live spec" \
  collects_live_only "$tmp/e2e-live-f2" 'ai-live\.spec\.ts:' E2E_AI_LIVE=1
expect_accept --what "process E2E_AI_LIVE=1" \
  "e2e live gating (f3) pnpm e2e segment, E2E_AI_LIVE=1 → no live spec" \
  script_collects_default "$tmp/e2e-live-f3" e2e 1
expect_accept --what "process E2E_AI_LIVE=1" \
  "e2e live gating (f4) pnpm verify-ui segment, E2E_AI_LIVE=1 → no live spec" \
  script_collects_default "$tmp/e2e-live-f4" verify-ui 1 .
expect_accept --what "an unset E2E_AI_LIVE with .env E2E_AI_LIVE=user" \
  "e2e live gating (f5) playwright --list, .env E2E_AI_LIVE=user → no live spec or skips" \
  collects_default "$tmp/e2e-live-f5"
expect_accept --what "process E2E_AI_LIVE=user" \
  "e2e live gating (f6) playwright --list, E2E_AI_LIVE=user → only the user live spec" \
  collects_live_only "$tmp/e2e-live-f6" 'ai-live-user-provider\.spec\.ts:' E2E_AI_LIVE=user \
    E2E_LIVE_USER_BASE_URL=http://127.0.0.1:9 E2E_LIVE_USER_API_KEY=fixture-only \
    E2E_LIVE_USER_MODEL=fixture-model
expect_reject --absent fixture-435-missing-base-url-key --absent fixture-435-missing-base-url-model \
  "user live config (missing E2E_LIVE_USER_BASE_URL)" \
  "Missing required variable: E2E_LIVE_USER_BASE_URL" \
  playwright_list "$tmp/e2e-live-f6" E2E_AI_LIVE=user \
    E2E_LIVE_USER_API_KEY=fixture-435-missing-base-url-key \
    E2E_LIVE_USER_MODEL=fixture-435-missing-base-url-model
expect_reject --absent http://fixture-435-missing-api-key.invalid --absent fixture-435-missing-api-key-model \
  "user live config (missing E2E_LIVE_USER_API_KEY)" \
  "Missing required variable: E2E_LIVE_USER_API_KEY" \
  playwright_list "$tmp/e2e-live-f6" E2E_AI_LIVE=user \
    E2E_LIVE_USER_BASE_URL=http://fixture-435-missing-api-key.invalid \
    E2E_LIVE_USER_MODEL=fixture-435-missing-api-key-model
expect_reject --absent http://fixture-435-missing-model.invalid --absent fixture-435-missing-model-key \
  "user live config (missing E2E_LIVE_USER_MODEL)" \
  "Missing required variable: E2E_LIVE_USER_MODEL" \
  playwright_list "$tmp/e2e-live-f6" E2E_AI_LIVE=user \
    E2E_LIVE_USER_BASE_URL=http://fixture-435-missing-model.invalid \
    E2E_LIVE_USER_API_KEY=fixture-435-missing-model-key
for failure in fill post-save cleanup-navigation screenshot post-save-screenshot cleanup-only extra-probe extra-probe-close unknown; do
  expect_reject "user rehearsal selector ($failure) real mode refusal" "requires AI_PROVIDER=mock" \
    playwright_list "$tmp/e2e-live-f6" E2E_AI_LIVE=user AI_PROVIDER= \
    E2E_LIVE_USER_BASE_URL=http://127.0.0.1:9 E2E_LIVE_USER_API_KEY=fixture-only \
    E2E_LIVE_USER_MODEL=fixture-model E2E_LIVE_USER_REHEARSAL_FAILURE="$failure"
done
expect_reject "user rehearsal selector (unknown) mock mode refusal" \
  "must be fill, post-save, cleanup-navigation, screenshot, post-save-screenshot, cleanup-only, extra-probe, or extra-probe-close" \
  playwright_list "$tmp/e2e-live-f6" E2E_AI_LIVE=user AI_PROVIDER=mock \
  E2E_LIVE_USER_BASE_URL=http://127.0.0.1:9 E2E_LIVE_USER_API_KEY=fixture-only \
  E2E_LIVE_USER_MODEL=fixture-model E2E_LIVE_USER_REHEARSAL_FAILURE=unknown
expect_accept --what "process E2E_AI_LIVE=user" \
  "e2e live gating (f7) pnpm e2e segment, E2E_AI_LIVE=user → no live spec" \
  script_collects_default "$tmp/e2e-live-f7" e2e user
expect_accept --what "process E2E_AI_LIVE=user" \
  "e2e live gating (f8) pnpm verify-ui segment, E2E_AI_LIVE=user → no live spec" \
  script_collects_default "$tmp/e2e-live-f8" verify-ui user .
rm -rf "$tmp"/e2e-live-*

# 10. Residue — reap every recorded fixture group, then sweep for anything that still names the root.
reap_fixtures
strays=$(fixture_strays)
if [ -n "$strays" ]; then
  echo "FAIL  fixture processes outlived the run (escaped their recorded group):"
  printf '%s\n' "$strays" | sed 's/^/        /'
  kill_strays "$strays"
  fail=$((fail + 1))
else
  echo "PASS  no process naming the fixture root outlived the run"
  pass=$((pass + 1))
fi

echo
echo "guardrail self-test: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
