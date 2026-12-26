#!/usr/bin/env bash
# scripts/deploy/bundle.sh: pnpm deploy:bundle (design D3, D7), run from the repository root. From a tree
# deploy:build would build, it writes deploy/out/mindsprout-<tag>.tar, the eight entries of design D3, and
# beside it mindsprout-<tag>.tar.sha256, one line in the format of sha256sum. A tag is bundled once: it
# refuses when either file is there, and when an image of the tag is not in the local daemon; it builds
# and pulls nothing, reads no target file and reaches no server. A run that fails leaves neither file.
set -u
unset TAR_OPTIONS # inherited GNU tar exclusions could hide a map or omit a bundle entry
export LC_ALL=C # ASCII ranges in file names and digests
CMD=deploy:bundle && . "$(dirname "${BASH_SOURCE[0]}")/commit.sh"
# sha256 FILE: the 64 lowercase hexadecimal characters of the SHA-256 of FILE.
sha256() {
  local sum
  sum=$(shasum -a 256 <"$1") && [[ ${sum:0:64} =~ ^[0-9a-f]{64}$ ]] && echo "${sum:0:64}"
}
# absent FILE: returns 0 when FILE does not exist; otherwise one line naming it, and 1.
absent() { [ ! -e "$1" ] || { dev_diagnostic "$CMD: $1 exists; a tag is bundled once"; return 1; }; }
lock_failure() {
  if [ -e "$tmp" ]; then
    dev_diagnostic "$CMD: $tmp exists: a run of the tag is under way or was stopped; remove it if none is under way"
  else
    dev_diagnostic "$CMD: cannot create $tmp"
  fi
  exit 1
}
# loaded REF: returns 0 when the local daemon holds REF; otherwise one line naming pnpm deploy:build, and 1.
loaded() {
  docker image inspect "$1" >/dev/null 2>&1 ||
    { dev_diagnostic "$CMD: $1 is not in the local daemon; run pnpm deploy:build first"; return 1; }
}

# Select by the exact app tag in docker save's manifest, independent of image order.
# Only pass literal, unique archive member names to tar. No layer path is unpacked.
app_layers() {
  tar -tf "$1" >"$tmp/members" &&
    tar -xOf "$1" manifest.json | node -e '
      const { readFileSync } = require("node:fs");
      const members = readFileSync(process.argv[2], "utf8").split("\n");
      const unique = name => members.includes(name) && members.indexOf(name) === members.lastIndexOf(name);
      const app = JSON.parse(readFileSync(0, "utf8")).filter(image =>
        Array.isArray(image.RepoTags) && image.RepoTags.includes(process.argv[1]));
      if (!unique("manifest.json") || app.length !== 1) process.exit(1);
      const layers = app[0].Layers;
      if (!Array.isArray(layers) || layers.length === 0) process.exit(1);
      for (const layer of layers) {
        if (typeof layer !== "string" || !unique(layer) ||
            !layer.split("/").every(part => /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(part))) process.exit(1);
        console.log(layer);
      }
    ' "$2" "$tmp/members"
}

# GNU tar needs external decompressors for compressed layers. Decode with the
# development machine's Node so the same plain tar stream reaches both tar variants.
layer_bytes() {
  node --input-type=module -e '
    import { readSync } from "node:fs";
    import { pipeline } from "node:stream/promises";
    import { createGunzip, createZstdDecompress } from "node:zlib";
    const header = Buffer.alloc(4);
    if (readSync(0, header, 0, 4, 0) !== 4) process.exit(1);
    const stages = [];
    if (header.readUInt16BE() === 0x1f8b) stages.push(createGunzip());
    if (header.readUInt32BE() === 0x28b52ffd) stages.push(createZstdDecompress());
    await pipeline(process.stdin, ...stages, process.stdout);
  '
}

# Inspect each layer before any overlay can hide an earlier source map. Bound
# scratch space to one compressed layer and propagate errors at every stage.
check_image_maps() (
  set -o pipefail
  app_layers "$1" "$2" >"$tmp/layers" || exit 1
  [ -s "$tmp/layers" ] || exit 1
  while IFS= read -r layer; do
    tar -xOf "$1" "$layer" >"$tmp/layer" &&
      layer_bytes <"$tmp/layer" | tar --ignore-zeros -tf - | awk '
        {
          gsub(/\/+/, "/")
          while (sub(/(^|\/)\.\//, "/")) {}
          if ($0 ~ /^\/?app\/\.next\/(server|build)\/.*\.map$/) bad=1
        }
        END { exit (!NR || bad) }' || exit 1
  done <"$tmp/layers"
)

# Read raw blobs, including the library list, from the same commit as the pins.
# Preserve Git's byte order for tar and accept only the simple names ship receives.
stage_files() {
  local name
  libs=()
  mkdir "$1" "$1/lib" && committed_blob deploy/bundle/deploy >"$1/deploy" &&
    committed_blob docs/engineering/deployment-operator.md >"$1/DEPLOY.md" || return 1
  for name in compose.yaml compose.http.yaml Caddyfile; do
    committed_blob "deploy/$name" >"$1/$name" || return 1
  done
  git ls-tree -z --name-only "$commit:deploy/bundle/lib" >"$tmp/lib-list" || return 1
  while IFS= read -r -d '' name; do
    [[ $name == *.sh ]] || continue
    [[ $name =~ ^[a-z0-9-]+[.]sh$ ]] && committed_blob "deploy/bundle/lib/$name" >"$1/lib/$name" || return 1
    libs+=("lib/$name")
  done <"$tmp/lib-list"
  [ "${#libs[@]}" -gt 0 ]
}

# stage DIR APP DB PROXY: 755 for deploy and lib/, 644 for every other file.
stage() {
  local images
  stage_files "$1" 2>/dev/null || { dev_diagnostic "$CMD: cannot stage the committed bundle files"; return 1; }
  docker save -o "$1/images.tar" "$2" "$3" "$4" &&
    { check_image_maps "$1/images.tar" "$2" 2>/dev/null || { dev_diagnostic "$CMD: source map check failed"; return 1; }; } &&
    images=$(sha256 "$1/images.tar") && printf '%s\n' "TAG=$tag" "APP_IMAGE=$2" "DB_IMAGE=$3" "PROXY_IMAGE=$4" \
    "IMAGES_SHA256=$images" >"$1/MANIFEST" && chmod 755 "$1/deploy" "$1/lib" && chmod 644 "$1"/lib/*.sh \
    "$1"/{images.tar,compose.yaml,compose.http.yaml,Caddyfile,MANIFEST,DEPLOY.md}
}
clean_tree && read_commit && db=$(committed_pin mindsprout-postgres db) && proxy=$(committed_pin mindsprout-caddy proxy) &&
  out=deploy/out/mindsprout-$tag.tar && absent "$out" && absent "$out.sha256" && tmp=deploy/out/.mindsprout-$tag.partial &&
  { [ ! -e "$tmp" ] || lock_failure; } &&
  loaded "mindsprout-app:$tag" && loaded "$db" && loaded "$proxy" || exit 1
mkdir -p deploy/out 2>/dev/null && mkdir "$tmp" 2>/dev/null || lock_failure
# A competitor may have published and released its lock during inspection. Only
# remove our empty directory in that case, before the trap can touch its files.
absent "$out" && absent "$out.sha256" || { rmdir "$tmp"; exit 1; }
# $tmp, the one staging directory of the tag, is its lock: mkdir fails when another run made it. It is in
# deploy/out/ so that each rename stays on one file system. On an exit before both renames, by a signal
# too, the trap removes $tmp and whichever of the two was renamed.
ok=
trap '[ -n "$ok" ] || rm -f "$out" "$out.sha256"; rm -rf "$tmp"' EXIT
# ustar holds no extended attribute and no pax header, so macOS tar adds no AppleDouble ._ entry either;
# numeric owner 0:0; the names in the bundle's fixed order. A tar that drops an entry (bsdtar does, exit
# 0, for a file over ustar's 8 GiB) is caught by the listing. macOS bsdtar can
# hide ._ entries from -tf, so the tests check the raw headers too.
stage "$tmp/b" "mindsprout-app:$tag" "$db" "$proxy" &&
  (cd "$tmp/b" && set -- deploy lib/ "${libs[@]}" images.tar compose.yaml compose.http.yaml Caddyfile MANIFEST DEPLOY.md &&
    tar --format=ustar --owner=0 --group=0 --numeric-owner --no-recursion -cf ../bundle.tar "$@" &&
    { [ "$(tar -tf ../bundle.tar)" = "$(printf '%s\n' "$@")" ] || { dev_diagnostic "$CMD: the bundle does not hold its entries"; false; }; }) &&
  sum=$(sha256 "$tmp/bundle.tar") && printf '%s  %s\n' "$sum" "${out##*/}" >"$tmp/bundle.sha256" &&
  mv "$tmp/bundle.tar" "$out" && mv "$tmp/bundle.sha256" "$out.sha256" && ok=1
