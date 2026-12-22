#!/usr/bin/env bash
# scripts/deploy/build.sh: pnpm deploy:build (design D2, D7), run from the repository root. It refuses a
# working tree for which `git status --porcelain` prints anything, then builds the app image for
# linux/amd64 as mindsprout-app:<first 12 characters of the commit>. The image's Node and pnpm are the
# pins of .tool-versions, passed as build arguments. It reads no target file and reaches no server.
set -u
# clean_tree: returns 0 when git status prints nothing; otherwise prints one line and returns 1.
clean_tree() {
  local status
  status=$(git status --porcelain --untracked-files=all) || return 1
  [ -z "$status" ] || { echo "deploy:build: the working tree is not clean; commit or stash first" >&2 && return 1; }
}
# pin TOOL: the version .tool-versions pins for TOOL, or one line naming TOOL and return 1.
pin() {
  local version
  version=$(awk -v tool="$1" '$1 == tool { print $2 }' .tool-versions)
  [ -n "$version" ] || { echo "deploy:build: .tool-versions pins no $1" >&2 && return 1; }
  echo "$version"
}
# build_app: builds mindsprout-app:<tag> for linux/amd64 from the Dockerfile of the current directory.
build_app() {
  local commit node pnpm
  commit=$(git rev-parse HEAD) && node=$(pin nodejs) && pnpm=$(pin pnpm) || return 1
  # No provenance attestation: the tag is then one single-platform manifest whatever buildx's defaults.
  docker buildx build --platform linux/amd64 --provenance=false --build-arg "NODE_VERSION=$node" \
    --build-arg "PNPM_VERSION=$pnpm" --tag "mindsprout-app:${commit:0:12}" --load .
}
clean_tree && build_app
