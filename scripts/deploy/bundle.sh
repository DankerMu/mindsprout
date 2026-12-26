#!/usr/bin/env bash
# scripts/deploy/bundle.sh: pnpm deploy:bundle (design D3, D7), run from the repository root. From a tree
# deploy:build would build, it writes deploy/out/mindsprout-<tag>.tar, the eight entries of design D3, and
# beside it mindsprout-<tag>.tar.sha256, one line in the format of sha256sum. A tag is bundled once: it
# refuses when either file is there, and when an image of the tag is not in the local daemon; it builds
# and pulls nothing, reads no target file and reaches no server. A run that fails leaves neither file.
set -u
unset TAR_OPTIONS # inherited GNU tar exclusions could hide a map or omit a bundle entry
export LC_ALL=C # one collation, so that the glob of lib/ lists its files in one order on every machine
CMD=deploy:bundle && . "$(dirname "${BASH_SOURCE[0]}")/commit.sh"
# sha256 FILE: the 64 lowercase hexadecimal characters of the SHA-256 of FILE.
sha256() {
  local sum
  sum=$(shasum -a 256 <"$1") && [[ ${sum:0:64} =~ ^[0-9a-f]{64}$ ]] && echo "${sum:0:64}"
}
# absent FILE: returns 0 when FILE does not exist; otherwise one line naming it, and 1.
absent() { [ ! -e "$1" ] || { echo "$CMD: $1 exists; a tag is bundled once" >&2 && return 1; }; }
# loaded REF: returns 0 when the local daemon holds REF; otherwise one line naming pnpm deploy:build, and 1.
loaded() {
  docker image inspect "$1" >/dev/null 2>&1 ||
    { echo "$CMD: $1 is not in the local daemon; run pnpm deploy:build first" >&2 && return 1; }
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

# stage DIR APP DB PROXY: writes the entries into the new directory DIR, with the modes of the bundle:
# 755 for deploy and lib/, 644 for every file. lib/ holds the shell files of deploy/bundle/lib/ only.
stage() {
  local images
  mkdir "$1" "$1/lib" && cp deploy/bundle/deploy "$1/deploy" && cp deploy/bundle/lib/*.sh "$1/lib/" &&
    cp deploy/compose.yaml deploy/compose.http.yaml deploy/Caddyfile "$1/" &&
    cp docs/engineering/deployment-operator.md "$1/DEPLOY.md" && docker save -o "$1/images.tar" "$2" "$3" "$4" &&
    { check_image_maps "$1/images.tar" "$2" 2>/dev/null || { echo "$CMD: source map check failed" >&2; return 1; }; } &&
    images=$(sha256 "$1/images.tar") && printf '%s\n' "TAG=$tag" "APP_IMAGE=$2" "DB_IMAGE=$3" "PROXY_IMAGE=$4" \
    "IMAGES_SHA256=$images" >"$1/MANIFEST" && chmod 755 "$1/deploy" "$1/lib" && chmod 644 "$1"/lib/*.sh \
    "$1"/{images.tar,compose.yaml,compose.http.yaml,Caddyfile,MANIFEST,DEPLOY.md}
}
clean_tree && tag=$(commit_tag) && db=$(pinned mindsprout-postgres db) && proxy=$(pinned mindsprout-caddy proxy) &&
  out=deploy/out/mindsprout-$tag.tar && absent "$out" && absent "$out.sha256" && tmp=deploy/out/.mindsprout-$tag.partial &&
  { [ ! -e "$tmp" ] || { echo "$CMD: $tmp exists: a run of the tag is under way or was stopped; remove it if none is under way" >&2 && false; }; } &&
  loaded "mindsprout-app:$tag" && loaded "$db" && loaded "$proxy" && mkdir -p deploy/out && mkdir "$tmp" || exit 1
# $tmp, the one staging directory of the tag, is its lock: mkdir fails when another run made it. It is in
# deploy/out/ so that each rename stays on one file system. On an exit before both renames, by a signal
# too, the trap removes $tmp and whichever of the two was renamed.
ok=
trap '[ -n "$ok" ] || rm -f "$out" "$out.sha256"; rm -rf "$tmp"' EXIT
# ustar holds no extended attribute and no pax header, so macOS tar adds no AppleDouble ._ entry either;
# numeric owner 0:0; the names in the bundle's fixed order. A tar that drops an entry (bsdtar does, exit
# 0, for a file over ustar's 8 GiB) is caught by the listing.
stage "$tmp/b" "mindsprout-app:$tag" "$db" "$proxy" &&
  (cd "$tmp/b" && set -- deploy lib/ lib/*.sh images.tar compose.yaml compose.http.yaml Caddyfile MANIFEST DEPLOY.md &&
    tar --format=ustar --owner=0 --group=0 --numeric-owner --no-recursion -cf ../bundle.tar "$@" &&
    { [ "$(tar -tf ../bundle.tar)" = "$(printf '%s\n' "$@")" ] || { echo "$CMD: the bundle does not hold its entries" >&2 && false; }; }) &&
  sum=$(sha256 "$tmp/bundle.tar") && printf '%s  %s\n' "$sum" "${out##*/}" >"$tmp/bundle.sha256" &&
  mv "$tmp/bundle.tar" "$out" && mv "$tmp/bundle.sha256" "$out.sha256" && ok=1
