#!/bin/bash
# Only the converter stage runs this. Ubuntu's signed indexes bind both binary
# packages and their corresponding sources to the same immutable snapshot.
set -euo pipefail
export LC_ALL=C DEBIAN_FRONTEND=noninteractive
cd /
snapshot=https://snapshot.ubuntu.com/ubuntu/20261229T000000Z
for suite in noble noble-updates noble-security; do
  for type in deb deb-src; do
    printf '%s [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] %s %s main universe\n' "$type" "$snapshot" "$suite"
  done
done > /tmp/material.list
apt=(apt-get -o Dir::Etc::SourceList=/tmp/material.list -o Dir::Etc::SourceParts=-
  -o Acquire::Retries=4 -o Acquire::https::Timeout=90)
inventory() {
  dpkg-query -W -f='${Package}\t${Version}\t${source:Package}\t${source:Version}\n' | sort
}
inventory > /tmp/base.tsv
"${apt[@]}" update --error-on=any
"${apt[@]}" install -y --no-install-recommends \
  libreoffice-writer-nogui=4:24.2.7-0ubuntu0.24.04.7 poppler-utils=24.02.0-1ubuntu9.11 poppler-data=0.4.12-1 \
  fonts-noto-cjk=1:20230817+repack1-3 fonts-liberation=1:2.1.5-3 fontconfig=2.15.0-1.1ubuntu2

inventory > /tmp/installed.tsv
comm -13 /tmp/base.tsv /tmp/installed.tsv > opt/material/packages.tsv
{
  while read -r pkg rest; do
    test -s "usr/share/doc/$pkg/copyright"
    sha256sum "usr/share/doc/$pkg/copyright"
  done < opt/material/packages.tsv
  sha256sum usr/share/common-licenses/*
} > opt/material/notices.sha256

# Include the entire source package (descriptor, upstream archives and distro
# patches) of each added or updated binary, even for indirect dependencies.
cd /opt/material
mkdir source
cd source
mapfile -t sources < <(awk '{print $3 "=" $4}' ../packages.tsv | sort -u)
fetch=("${apt[@]}" source --only-source --download-only)
"${fetch[@]}" --print-uris "${sources[@]}" | \
  awk '/^\047/ { if ($4 !~ /^SHA512:/) exit 1; print substr($4,8) "  " $2 }' | sort > ../sources.sha512
"${fetch[@]}" "${sources[@]}"
sha512sum -c ../sources.sha512
rm -f /tmp/{base.tsv,installed.tsv,material.list}
rm -rf /var/lib/apt/lists/*
