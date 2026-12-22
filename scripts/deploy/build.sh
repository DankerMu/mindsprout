#!/usr/bin/env bash
# scripts/deploy/build.sh: pnpm deploy:build (design D2, D7), run from the repository root. It refuses a
# working tree for which `git status --porcelain` prints anything, then builds the app image for
# linux/amd64 as mindsprout-app:<first 12 characters of the commit>. The image's Node and pnpm are the
# pins of .tool-versions, passed as build arguments. Then it pulls the official Postgres and Caddy images
# that deploy/compose.yaml pins and gives each its local tag (design D3). It reads no target file and
# reaches no server but the official image registry.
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
# pinned NAME SERVICE: the image of SERVICE in deploy/compose.yaml when it is NAME:sha256-<64 lowercase
# hexadecimal characters>, the local tag of a pin; otherwise one line naming it, and return 1.
pinned() {
  local ref
  ref=$(awk -v s="  $2:" '/^[^[:space:]#]/ { in_s = /^services:/ } in_s && /^  [^[:space:]#]/ { svc = $0 }
    in_s && svc == s && $1 == "image:" { print $2 }' deploy/compose.yaml)
  [[ $ref =~ ^$1:sha256-[0-9a-f]{64}$ ]] ||
    { echo "deploy:build: the $2 image of deploy/compose.yaml is not $1:sha256-<digest>: ${ref:-none}" >&2 && return 1; }
  echo "$ref"
}
# pull_pin REF REPOSITORY: pulls the digest of REF from REPOSITORY for linux/amd64 and tags it REF once
# the pulled image is linux/amd64: a pin of the multi-arch index or of another platform is not, and
# gets no tag.
pull_pin() {
  local from="${2}@sha256:${1##*:sha256-}" platform
  docker pull --platform linux/amd64 "$from" &&
    platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$from") || return 1
  [ "$platform" = linux/amd64 ] || { echo "deploy:build: $1 is $platform, not linux/amd64" >&2 && return 1; }
  docker tag "$from" "$1"
}
clean_tree && db=$(pinned mindsprout-postgres db) && proxy=$(pinned mindsprout-caddy proxy) && build_app &&
  pull_pin "$db" postgres && pull_pin "$proxy" caddy
