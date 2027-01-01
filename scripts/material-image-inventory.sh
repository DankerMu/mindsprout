#!/bin/sh
# Run as the unprivileged application user, on a read-only image with no network.
set -eu
for tool in soffice pdfimages pdftocairo pdftotext pdftoppm pdfinfo fc-list; do
  command -v "$tool" >/dev/null
done
for tool in pdfimages pdftocairo pdftotext pdftoppm pdfinfo; do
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
  7a0c988f9debd12b30665b59f2332d562d9a11e72cf0e1d941588b6ffa271ba4 \
  3b281050100b10785431330aa4ab0dde773a5deebaa39e06bf411e4f1bcf5152 \
  6e383aa2acbee3dcef6d86f4bb122d450f96045f7e27e547f05435d5d3b1baa9 \
  0dc589c1288b94d92928e5d206d843f5411285ac6062aa9da0eba956a22ddff5 \
  cbba0a1c725cf261dbccd1db8649d443e5f9b50ec04e272b1a5b24d3907f2b5c
