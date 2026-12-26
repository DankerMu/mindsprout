# scripts/deploy/commit.sh: what pnpm deploy:build and deploy:bundle read of the commit they run at
# (design D2, D3), sourced from the repository root. CMD, set by the sourcing command, starts each
# refusal, which is one line on stderr.
# Refuse even when the bundle's own writer is missing or modified. Redirect
# the subshell so bash 3.2 cannot retry a failed write on the caller's stdout.
dev_refuse() {
  (trap '' PIPE; printf '%s\n' "$1") >&2 || :
  return 1
}

# clean_tree: returns 0 when git status prints nothing; otherwise prints one line and returns 1.
clean_tree() {
  local status
  status=$(git status --porcelain --untracked-files=all) || return 1
  [ -z "$status" ] || dev_refuse "$CMD: the working tree is not clean; commit or stash first"
}
# Only build and bundle need the image reader, after the dirty-tree check.
load_image_reader() { . "${BASH_SOURCE[0]%/*}/../../deploy/bundle/lib/images.sh"; }
# Resolve HEAD once. Bundle needs the complete id as well as the 12-character image tag.
read_commit() {
  commit=$(git rev-parse HEAD) && tag=${commit:0:12}
}
commit_tag() {
  local commit tag
  read_commit && echo "$tag"
}
committed_blob() { git cat-file blob "$commit:$1"; }
committed_pin() (
  set -o pipefail
  committed_blob deploy/compose.yaml 2>/dev/null | pinned "$1" "$2" -
)
