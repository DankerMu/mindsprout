#!/usr/bin/env bash
# Local only. Bash -p suppresses ambient startup files and inherited shell functions.
set -eu
# A different object store, checkout or replacement ref would invalidate the image tag.
for name in "${!GIT_@}"; do unset "$name"; done
export GIT_NO_REPLACE_OBJECTS=1 GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
# Never hydrate a partial clone. Deny transports even on Git without the lazy-fetch switch.
export GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL=
CMD=test:material-image
. scripts/deploy/commit.sh
phases=(inventory sandbox)
if [ "$#" -gt 0 ]; then
  [ "$#" -eq 1 ] && [[ "$1" = inventory || "$1" = sandbox ]] ||
    dev_refuse "$CMD: expected inventory, sandbox or no phase"
  phases=("$1")
fi

# The client must never silently switch to a remote engine or inject proxies from config.json.
[ -z "${DOCKER_CONTEXT:-}" ] || dev_refuse "$CMD: unset DOCKER_CONTEXT for local qualification"
host=${DOCKER_HOST:-unix:///var/run/docker.sock}
[[ "$host" =~ ^unix:///[a-zA-Z0-9_./-]+$ ]] || dev_refuse "$CMD: a local Unix socket is required"
work=$(mktemp -d /tmp/material-image.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
mkdir "$work/client" "$work/suite" "$work/suite/intake"
client() {
  /usr/bin/env -i PATH="$PATH" HOME="$work/client" docker --config "$work/client" --host "$host" "$@" 2>/dev/null
}

read_commit 2>/dev/null && [[ "$commit" =~ ^[a-f0-9]{40}$ ]] || dev_refuse "$CMD: cannot resolve HEAD"
app="mindsprout-app:$tag"
identity=$(client image inspect --format '{{.Os}}/{{.Architecture}} {{.Id}}' "$app") ||
  dev_refuse "$CMD: missing local image $app"
[[ "$identity" =~ ^linux/amd64\ (sha256:[a-f0-9]{64})$ ]] ||
  dev_refuse "$CMD: invalid local linux/amd64 image $app"
image=${BASH_REMATCH[1]}

# Only Git blobs enter the mount. A symlink or modified working copy is not an input.
git ls-tree -rz "$commit" -- tests/support/intake > "$work/entries" 2>/dev/null ||
  dev_refuse "$CMD: cannot read fixture tree"
while IFS= read -r -d '' entry; do
  path=${entry#*$'\t'}
  [[ "$entry" = '100644 blob '* && "$path" =~ ^tests/support/intake/(manifest\.json|[0-9]{2}\.(docx?|md\.gz|txt|pdf))$ ]] ||
    dev_refuse "$CMD: invalid fixture entry"
  committed_blob "$path" > "$work/suite/intake/${path##*/}" 2>/dev/null ||
    dev_refuse "$CMD: cannot read fixture blob"
done < "$work/entries"
[ -s "$work/suite/intake/manifest.json" ] || dev_refuse "$CMD: missing fixture manifest"
for phase in "${phases[@]}"; do
  driver="scripts/material-image-$phase.sh"
  entry=$(git ls-tree "$commit" -- "$driver" 2>/dev/null) &&
    [[ "$entry" = '100644 blob '* ]] &&
    committed_blob "$driver" > "$work/suite/$phase.sh" 2>/dev/null &&
    [ -s "$work/suite/$phase.sh" ] || dev_refuse "$CMD: missing $phase driver"
done
chmod -R a+rX "$work/suite"

for phase in "${phases[@]}"; do
  printf '%s: %s %s %s\n' "$CMD" "$phase" "$app" "$image"
  # Only the sandbox phase needs writable space, private to its disposable container.
  set --
  if [ "$phase" = sandbox ]; then
    set -- --tmpfs /tmp:rw,noexec,nodev,nosuid,size=256m,mode=1777
  fi
  client run --rm --pull=never --platform=linux/amd64 --network=none \
    --read-only --no-healthcheck --user=10001:10001 --cap-drop=ALL \
    --security-opt=no-new-privileges "$@" \
    --mount "type=bind,src=$work/suite,dst=/qualification,readonly" \
    --entrypoint=/bin/sh "$image" "/qualification/$phase.sh" >/dev/null ||
      dev_refuse "$CMD: $phase failed"
  printf '%s: %s passed\n' "$CMD" "$phase"
done
