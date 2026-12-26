#!/usr/bin/env bash
# scripts/deploy/build.sh: pnpm deploy:build (design D2, D7), run from the repository root. It refuses a
# working tree for which `git status --porcelain` prints anything, then builds the app image for
# linux/amd64 as mindsprout-app:<first 12 characters of the commit>. The image's Node and pnpm are the
# pins of .tool-versions, passed as build arguments. Then it pulls the official Postgres and Caddy images
# that deploy/compose.yaml pins and gives each its local tag (design D3). It reads no target file and
# reaches no server but the official image registry.
set -u
# The image reader uses LC_ALL=C for awk. Give Homebrew bash a locale to restore after the fork.
export LANG=${LANG:-C}
CMD=deploy:build && . "$(dirname "${BASH_SOURCE[0]}")/commit.sh"
# pin TOOL: the version .tool-versions pins for TOOL, or one line naming TOOL and return 1.
pin() {
  local version
  version=$(awk -v tool="$1" '$1 == tool { print $2 }' .tool-versions)
  [ -n "$version" ] || { dev_refuse "$CMD: .tool-versions pins no $1"; return 1; }
  echo "$version"
}
# build_app: builds mindsprout-app:<tag> for linux/amd64 from the Dockerfile of the current directory.
build_app() {
  local tag node pnpm
  tag=$(commit_tag) && node=$(pin nodejs) && pnpm=$(pin pnpm) || return 1
  # No provenance attestation: the tag is then one single-platform manifest whatever buildx's defaults.
  docker buildx build --platform linux/amd64 --provenance=false --build-arg "NODE_VERSION=$node" \
    --build-arg "PNPM_VERSION=$pnpm" --tag "mindsprout-app:$tag" --load .
}
# pull_pin REF REPOSITORY: pulls the digest of REF from REPOSITORY for linux/amd64 and tags it REF once
# the pulled image is linux/amd64: a pin of the multi-arch index or of another platform is not, and
# gets no tag.
pull_pin() {
  local from="${2}@sha256:${1##*:sha256-}" platform
  docker pull --platform linux/amd64 "$from" &&
    platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$from") || return 1
  [ "$platform" = linux/amd64 ] || { dev_refuse "$CMD: $1 is $platform, not linux/amd64"; return 1; }
  docker tag "$from" "$1"
}
clean_tree && load_image_reader && db=$(pinned mindsprout-postgres db) && proxy=$(pinned mindsprout-caddy proxy) && build_app &&
  pull_pin "$db" postgres && pull_pin "$proxy" caddy
