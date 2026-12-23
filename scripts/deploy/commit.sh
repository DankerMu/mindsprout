# scripts/deploy/commit.sh: what pnpm deploy:build and deploy:bundle read of the commit they run at
# (design D2, D3), sourced from the repository root. CMD, set by the sourcing command, starts each
# refusal, which is one line on stderr.
# clean_tree: returns 0 when git status prints nothing; otherwise prints one line and returns 1.
clean_tree() {
  local status
  status=$(git status --porcelain --untracked-files=all) || return 1
  [ -z "$status" ] || { echo "$CMD: the working tree is not clean; commit or stash first" >&2 && return 1; }
}
# commit_tag: the tag of the commit, its first 12 characters.
commit_tag() {
  local commit
  commit=$(git rev-parse HEAD) && echo "${commit:0:12}"
}
# pinned NAME SERVICE: the image of SERVICE in deploy/compose.yaml when it is NAME:sha256-<64 lowercase
# hexadecimal characters>, the local tag of a pin; otherwise one line naming it, and return 1.
pinned() {
  local ref
  ref=$(awk -v s="  $2:" '/^[^[:space:]#]/ { in_s = /^services:/ } in_s && /^  [^[:space:]#]/ { svc = $0 }
    in_s && svc == s && $1 == "image:" { print $2 }' deploy/compose.yaml)
  [[ $ref =~ ^$1:sha256-[0-9a-f]{64}$ ]] ||
    { echo "$CMD: the $2 image of deploy/compose.yaml is not $1:sha256-<digest>: ${ref:-none}" >&2 && return 1; }
  echo "$ref"
}
