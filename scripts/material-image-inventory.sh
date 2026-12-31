#!/bin/sh
# Run as the unprivileged application user, on a read-only image with no network.
set -eu
for tool in soffice pdftotext pdftoppm pdfinfo fc-list; do
  command -v "$tool" >/dev/null
done
for tool in pdftotext pdftoppm pdfinfo; do
  "$tool" -v >/dev/null 2>&1
done
fonts=$(fc-list :lang=zh family)
[ -n "$fonts" ]
[ "$(fc-match -f '%{family}' 'Noto Sans CJK SC:lang=zh-cn')" = 'Noto Sans CJK SC' ]
[ "$(fc-match -f '%{family}' 'Liberation Sans:lang=en')" = 'Liberation Sans' ]

# Independent SHA-256 pins of the binary/source version table, notices, source
# archive checksums, Writer registry and installed runtime payload.
cd /
exec sh opt/material/verify.sh \
  83cc638a2ae5fe881b0cd27122ac989a13bfc60ed44efa72afd5620170c2e430 \
  e079aa5e1bb3099ce4b9da996ae0c0446b1919a5c6881b91816c2d5d695a46a1 \
  ae80c4324fc7488e6224a112910a7000cb5e149e8912ea4d70a5e1ecee520181 \
  0dc589c1288b94d92928e5d206d843f5411285ac6062aa9da0eba956a22ddff5 \
  abf67e5bfb22057cabf3535b6bbf4dcee430b56b8dffe25e9d7e4e27bce9e7a3
