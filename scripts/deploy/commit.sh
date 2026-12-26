# scripts/deploy/commit.sh: what pnpm deploy:build and deploy:bundle read of the commit they run at
# (design D2, D3), sourced from the repository root. CMD, set by the sourcing command, starts each
# refusal, which is one line on stderr.
# Resolve both libraries before bundle changes directory to check its archive.
load_commit_libraries() {
  local path=${BASH_SOURCE[0]}
  [[ $path = /* ]] || path=$PWD/$path
  . "${path%/*}/target.sh" && . "${path%/*}/../../deploy/bundle/lib/images.sh"
}
load_commit_libraries || return 1

# clean_tree: returns 0 when git status prints nothing; otherwise prints one line and returns 1.
clean_tree() {
  local status
  status=$(git status --porcelain --untracked-files=all) || return 1
  [ -z "$status" ] || { dev_diagnostic "$CMD: the working tree is not clean; commit or stash first"; return 1; }
}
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
