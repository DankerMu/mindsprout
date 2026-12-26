# scripts/deploy/tree.test.sh: standing tests over the tree that gate every later task of group 3. Each
# search term starts with a bracket expression, [s]sh for ssh, so that this file does not match itself.

# files PATH...: the files under PATH... that a commit would hold, tracked or new and not ignored.
files() { (cd "$REPO" && git ls-files --cached --others --exclude-standard -- "$@"); }
# none ERE PATH...: no file under PATH... matches ERE, ignoring case.
none() {
  local hits
  hits=$(files "${@:2}" | (cd "$REPO" && tr '\n' '\0' | xargs -0 grep -liE -- "$1" 2>&1))
  [ -z "$hits" ] || fail "[$1] found in: $hits"
}
# hosts ALLOWED PATH...: every IPv4 address, SSH destination's host and URL's host under PATH... is ALLOWED.
# A bare host name or alias has no shape a search tells from a word; the ignore rule keeps the target out.
hosts() {
  local found
  found=$(files "${@:2}" | (cd "$REPO" && tr '\n' '\0' | xargs -0 grep -ohE \
    '([0-9]{1,3}\.){3}[0-9]{1,3}|[A-Za-z0-9._-]+@[A-Za-z0-9.-]+|:/{2}([^/@[:space:]]*@)?(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+)' 2>&1) |
    sed -E 's#^:/{2}([^@]*@)?##; s#^[^@]*@##' | grep -vxE "$1")
  [ -z "$found" ] || fail "hosts named: $found"
}

test_tree_holds_the_files_the_searches_cover() {
  local list f
  list=$(files deploy scripts/deploy)
  for f in deploy/bundle/{deploy,lib/common.sh} deploy/target.conf.example scripts/deploy/{wrapper,tree.test}.sh; do
    grep -qx "$f" <<<"$list" || fail "$f is not in the tree"
  done
}

test_bundle_holds_the_command_and_shell_files_run_by_no_node() {
  local f bad
  bad=$(files deploy/bundle | grep -vxE 'deploy/bundle/deploy|deploy/bundle/lib/[a-z0-9-]+\.sh')
  [ -z "$bad" ] || fail "not the deploy command or a shell file under lib/: $bad"
  same "$(head -n 1 "$REPO/deploy/bundle/deploy")" '#!/bin/sh' "the deploy command's interpreter"
  [ -x "$REPO/deploy/bundle/deploy" ] || fail "deploy/bundle/deploy is not executable"
  for f in $(files deploy/bundle); do
    ! head -n 1 "$REPO/$f" | grep -qE '^#!.*[n]ode' || fail "$f is run by node"
  done
}

test_bundle_names_no_ssh_and_no_host_but_loopback_and_the_services() {
  none '(^|[^a-z0-9_])([s]sh|[s]cp)([^a-z0-9_]|$)' deploy/bundle
  hosts 'localhost|127\.[0-9.]+|::1|\[::1\]|app|db' deploy/bundle
}

test_scripts_name_no_host_but_loopback_and_made_up_example_names() {
  hosts 'localhost|127\.[0-9.]+|::1|\[::1\]|[A-Za-z0-9.-]+\.example' scripts/deploy
}

# Review every direct stderr write. Looking only for an adjacent && exit misses
# redirections on a group, before the message, or split from && by a newline.
test_bundle_holds_no_refusal_that_needs_its_line_written() {
  local ere='>&[[:space:]]*2|/dev/stderr' s writes
  for s in 'echo x >&2 && exit 2' 'echo x >&2 && return 2' 'echo x >&2 &&' 'echo x >&2&&exit 2' \
    'echo x 1>&2 && exit 2' 'printf "%s\n" x >&2 && exit 2' 'echo x >&2 && { exit 2; }' \
    'echo >&2 "deploy: x" && exit 2' 'echo x >/dev/stderr && exit 2' 'echo x >& 2 && exit 2' \
    $'echo x >&2 \\\n&& exit 2' '{ echo x && exit 2; } >&2'; do
    grep -qE -- "$ere" <<<"$s" || fail "[$ere] misses [$s]"
  done
  # Pin both writers' redirections on the subshell. Only bash 3.2 as sh
  # retries a failed printf on stdout in the bundle tests, outside Linux CI.
  writes=$(files deploy/bundle scripts/deploy/{target,commit,build,bundle}.sh |
    (cd "$REPO" && tr '\n' '\0' | xargs -0 grep -HE -- "$ere")) || fail 'cannot list stderr writes'
  same "$writes" "$(cat <<'WRITES'
deploy/bundle/lib/common.sh:diagnostic() { (trap '' PIPE; printf '%s\n' "$1") >&2 || :; }
deploy/bundle/lib/images.sh:    { printf '%s\n' "${CMD:-deploy}: the $2 image of deploy/compose.yaml is not $1:sha256-<digest>: ${ref:-none}" >&2; exit 1; }
deploy/bundle/lib/secrets.sh:      printf 'value of %s: ' "$key" >&2 || :
deploy/bundle/lib/secrets.sh:    [ -z "$saved" ] || printf '\n' >&2 || :
scripts/deploy/commit.sh:  (trap '' PIPE; printf '%s\n' "$1") >&2 || :
WRITES
)" 'bundle and development stderr writes'
}

test_tracked_files_hold_no_forbidden_step() {
  local w='([^a-z0-9_]|$)' b='(^|[^a-z0-9_])'
  none "$b(a[p]t(-get)?|y[u]m|d[n]f|z[y]pper|a[p]k|b[r]ew|p[i]p3?|n[p]m|p[n]pm|y[a]rn|s[n]ap)([[:space:]]+-[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?)*[[:space:]]+(install|add)$w" deploy scripts/deploy
  none "g[e]t\.docker\.com|$b(c[u]rl|w[g]et)${w}[^|]*\|[[:space:]]*(sudo[[:space:]]+)?(ba|z|da)?sh$w" deploy scripts/deploy
  none "p[g]_restore|$b(d[r]op|t[r]uncate)[[:space:]]+(table|schema|database|index|view|role|user|owned|sequence|type|function|extension)$w" deploy scripts/deploy
  none "$b(t[r]uncate[[:space:]]+((only|table)[[:space:]]+)?\"?[a-z_]|d[e]lete[[:space:]]+from[[:space:]]+(\"?[a-z_]+\"?\.)?\"?s[c]hema_migrations)" deploy scripts/deploy
  none "$b(c[r]on|c[r]ontab|s[y]stemd-run|O[n]Calendar)$w|\.t[i]mer$w" deploy scripts/deploy
  local send="$b([s]sh|[s]cp|[r]sync|[s]ftp|[c]url)$w" dump='(d[u]mp|b[a]ckups/)'
  none "$dump.*$send|$send.*$dump" deploy scripts/deploy
  local out="$b(echo|cat|cp|scp|rsync|curl|wget|tee|head|tail|less|more)$w" key='P[R]OVIDER_KEY_ENCRYPTION_SECRET'
  none "$key.*$out|$out.*$key" deploy scripts/deploy
  none 'd[m]xapi' deploy scripts/deploy
}

test_scripts_and_subcommands_are_only_those_of_design_d7() {
  local bad
  bad=$(sed -nE 's/^[[:space:]]*"((r[e]lease|d[e]ploy):[^"]*)"[[:space:]]*:.*/\1/p' "$REPO/package.json" |
    grep -vxE 'deploy:(build|bundle|ship|preflight|secrets|load|up|status|ca|tunnel)')
  [ -z "$bad" ] || fail "package.json scripts outside design D7: $bad"
  # Each label of each arm of the top-level case: the first line after `case ... in` or after an arm's `;;`.
  # An arm on the `case ... in` line itself is reported, and so is a case that yields no label at all.
  bad=$(awk '/^[[:space:]]*(#|$)/ { next }
    d == 1 && arm && !/^[[:space:]]*esac/ { arm = 0; l = $0; sub(/^[[:space:]]*\(?/, "", l); sub(/\).*/, "", l)
      gsub(/[[:space:]]/, "", l); n = split(l, a, "|"); for (i = 1; i <= n; i++) { k++; print a[i] } }
    { l = " " $0 " "; o = gsub(/[[:space:];(|&]case[[:space:]]+[^[:space:]]+[[:space:]]+in[[:space:]]/, "", l)
      c = gsub(/[[:space:];]esac[[:space:];)]/, "", l); r = " " $0 " "
      if (d == 0 && o && match(r, /[[:space:];(|&]case[[:space:]]+[^[:space:]]+[[:space:]]+in[[:space:]]/) &&
        substr(r, RSTART + RLENGTH) ~ /^[[:space:]]*[^[:space:]#]/) print "an arm on the case line"
      if (d == 0 && o) arm = 1; d += o - c; l = $0; gsub(/;;[[:space:]]*esac/, "", l) }
    d == 1 && l ~ /;;[[:space:]]*[^[:space:]#]/ { print "two arms on one line" }
    d == 1 && l ~ /;;[[:space:]]*(#.*)?$/ { arm = 1 }
    END { if (d) print "an unbalanced case"; if (!k) print "no arm parsed" }' "$REPO/deploy/bundle/deploy" | grep -vxE 'preflight|secrets|load|up|status|ca|\*')
  [ -z "$bad" ] || fail "deploy subcommands outside design D7: $bad"
}

test_target_file_is_ignored_and_its_example_is_made_up() {
  (cd "$REPO" && git check-ignore -q deploy/target.conf) || fail "deploy/target.conf is not ignored"
  (cd "$REPO" && git check-ignore -q deploy/out/mindsprout-0123456789ab.tar) || fail "deploy/out/ is not ignored"
  same "$(cd "$REPO" && git ls-files deploy/out)" "" "the tracked files under deploy/out/"
  ! files deploy | grep -qx deploy/target.conf || fail "deploy/target.conf would be committed"
  grep -qxE 'DEPLOY_SSH=[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.example' "$REPO/deploy/target.conf.example" ||
    fail "the example's DEPLOY_SSH is not a made-up destination under .example"
}
