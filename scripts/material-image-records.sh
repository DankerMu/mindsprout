#!/bin/sh
# The caller supplies the pins from the same commit as the mounted driver.
# Check the indexes before using any path or package name from them.
set -eu
export LC_ALL=C
dir=opt/material
office=usr/lib/libreoffice
printf '%s  %s\n' "$1" "$dir/packages.tsv" "$2" "$dir/notices.sha256" \
  "$3" "$dir/sources.sha512" "$4" "$office/share/registry/writer.xcd" | sha256sum -c -
names=$(cut -f1 "$dir/packages.tsv")
# Positional names come exclusively from the authenticated table.
installed=$(dpkg-query -W -f='${db:Status-Status}\t${Package}\t${Version}\t${source:Package}\t${source:Version}\n' $names)
printf '%s\n' "$installed" | sed -n 's/^installed[[:space:]]//p' | sort | cmp - "$dir/packages.tsv"

# Package metadata survives file deletion. Bind executable bits, symlink targets
# and bytes of the installed binaries, libraries, filters, fonts and data files.
node --input-type=module - "$5" $names <<'NODE'
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync, statSync } from 'node:fs';
const [expected, ...packages] = process.argv.slice(2);
const listing = execFileSync('dpkg-query', ['-L', ...packages], { encoding: 'utf8' });
const hash = createHash('sha256');
for (const entry of new Set(listing.split('\n').sort())) {
  if (!/^\/usr\/(bin|lib|share\/(fonts|libreoffice|poppler))\//u.test(entry)) continue;
  const path = entry.slice(1);
  const info = statSync(path);
  const target = lstatSync(path).isSymbolicLink() ? readlinkSync(path) : '';
  const digest = info.isFile() ? createHash('sha256').update(readFileSync(path)).digest('hex') : '';
  if (digest || target) hash.update(JSON.stringify([path, target, info.mode & 0o111, digest]) + '\n');
}
if (hash.digest('hex') !== expected) throw Error('Unexpected converter payload');
NODE

# The soffice wrapper starts these programs. Check their base-image dependencies
# as well as the two Word filter libraries without launching a conversion.
for binary in oosplash soffice.bin libmswordlo.so libwriterfilterlo.so; do
  file=$office/program/$binary
  [ -s "$file" ]
  case "$binary" in oosplash|soffice.bin) [ -x "$file" ] ;; esac
  dependencies=$(ldd "$file")
  case "$dependencies" in ''|*'not found'*) exit 1 ;; esac
done
sha256sum -c "$dir/notices.sha256"
cd "$dir/source"
sha512sum -c ../sources.sha512
