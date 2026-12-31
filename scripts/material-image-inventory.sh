#!/bin/sh
# The minimum offline conversion tools. A missing command or missing CJK font fails inventory.
set -eu
for tool in soffice pdftotext pdftoppm pdfinfo fc-list; do
  command -v "$tool" >/dev/null
done
fonts=$(fc-list :lang=zh family)
[ -n "$fonts" ]
