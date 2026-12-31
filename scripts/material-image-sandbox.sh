#!/bin/sh
# Run probes under the application uid. No open document or host writable mounts.
set -eu
umask 077
job=$(mktemp -d /tmp/mindsprout-XXXXXX)
cd "$job"
echo ok > allowed
echo private > ../unrelated
ln -s ../unrelated indirect
# The probe is a separate executable, never a selectable document operation.
MATERIAL_SENTINEL=private /opt/material/probe 9<../unrelated
[ "$(cat written)" = ok ]
refuse() {
  if message=$("$@" 2>&1); then exit 1; else result=$?; fi
  [ "$result" = 42 ] && [ "$message" = '422 conversion-failed' ]
}
refuse /opt/material/launch probe
refuse /opt/material/launch page 101
refuse /opt/material/launch marks 00
refuse /opt/material/launch marks 101
refuse /opt/material/launch docx --extra
ln -s allowed source.pdf
refuse /opt/material/launch info
rm source.pdf
cp /qualification/intake/18.pdf source.pdf
ln source.pdf duplicate
refuse /opt/material/launch info
rm duplicate
chmod 755 .
refuse /opt/material/launch info
chmod 700 .
# A lower hard limit makes installing the policy impossible before any file read.
(ulimit -v 524288 && refuse /opt/material/launch info)
[ ! -e info ]
/opt/material/launch info
[ -s info ]
# Poppler exits successfully with empty text if the CID mapping is missing.
[ -f info.errors ]
[ ! -s info.errors ]
/opt/material/launch text
[ -f text.errors ]
[ ! -s text.errors ]
grep -q '>西床</word>' text.xml
visual() {
  /opt/material/launch "$@"
  [ -f visual.errors ]
  [ ! -s visual.errors ]
  rm visual.errors
}
visual images
grep -q '^ *4 .*image' images
visual marks 1
grep -q 'xlink:href="#glyph-' marks-1.svg
visual marks 3
grep -q '^</svg>' marks-3.svg
visual page 2
[ -s page-2.png ]
rm source.pdf info info.errors
printf 'plain text' >source.pdf
if /opt/material/launch info; then exit 1; else result=$?; fi
[ "$result" = 45 ]
[ ! -e info ]
