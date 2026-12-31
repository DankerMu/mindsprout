#!/bin/sh
# The caller supplies the four pins from the same commit as the mounted driver.
# Check the indexes before using any path or package name from them.
set -eu
export LC_ALL=C
dir=opt/material
office=usr/lib/libreoffice
printf '%s  %s\n' "$1" "$dir/packages.tsv" "$2" "$dir/notices.sha256" \
  "$3" "$dir/sources.sha512" "$4" "$office/share/registry/writer.xcd" | sha256sum -c -
for filter in libmswordlo.so libwriterfilterlo.so; do
  [ -s "$office/program/$filter" ]
done

names=$(cut -f1 "$dir/packages.tsv")
# Positional names come exclusively from the authenticated table.
installed=$(dpkg-query -W -f='${db:Status-Status}\t${Package}\t${Version}\t${source:Package}\t${source:Version}\n' $names)
printf '%s\n' "$installed" | sed -n 's/^installed[[:space:]]//p' | sort | cmp - "$dir/packages.tsv"
sha256sum -c "$dir/notices.sha256"
cd "$dir/source"
sha512sum -c ../sources.sha512
