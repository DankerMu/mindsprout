# Dockerfile: the app image of design D2, linux/amd64 on Ubuntu 24.04, the one Linux base the patched
# Next.js native package is qualified on (docs/engineering/native-hmr.md). Only pnpm deploy:build
# (scripts/deploy/build.sh) builds it: it passes the pins of .tool-versions as NODE_VERSION and
# PNPM_VERSION, which have no default here, so .tool-versions stays the one home of the pins.

# node: the official Node tarball of the pinned version, checked against its release's SHASUMS256.txt.
FROM --platform=linux/amd64 ubuntu:24.04 AS node
ARG NODE_VERSION
RUN test -n "$NODE_VERSION" && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl xz-utils && cd /tmp \
  && curl -fsSLO "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz" \
  && curl -fsSLO "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" \
  && grep " node-v$NODE_VERSION-linux-x64.tar.xz\$" SHASUMS256.txt | sha256sum -c - \
  && mkdir /opt/node && tar -xJf "node-v$NODE_VERSION-linux-x64.tar.xz" -C /opt/node --strip-components=1 --no-same-owner

# Keep the compiler and the LibreOfficeKit headers out of the runtime.
FROM node AS launcher
WORKDIR /build
RUN rm /etc/apt/sources.list.d/ubuntu.sources && for suite in noble noble-updates noble-security; do \
    echo "deb https://snapshot.ubuntu.com/ubuntu/20261229T000000Z $suite main"; done > /etc/apt/sources.list \
  && apt-get -o Acquire::Retries=4 update --error-on=any \
  && apt-get -o Acquire::Retries=4 install -y --no-install-recommends gcc libc6-dev zlib1g-dev libexpat1-dev \
  && apt-get download libreofficekit-dev=4:24.2.7-0ubuntu0.24.04.7 \
  && dpkg-deb -x libreofficekit-dev_*.deb /kit
COPY scripts/converter/ ./
RUN mkdir /out && flags="-O2 -Wall -Wextra -Werror" \
  && cc $flags policy.c launch.c -o /out/launch \
  && cc $flags policy.c probe.c -o /out/probe \
  && cc $flags -I/kit/usr/include admit.c package.c word.c -ldl -o /out/word -lz -lexpat

# base: Ubuntu with that Node and the pinned pnpm from the npm registry, both checked by version.
# The converter package delta is relative to this precise amd64 root filesystem.
FROM --platform=linux/amd64 ubuntu:24.04@sha256:2cdbdced2e493da98397988c0b9d4da21e8d4e4294a9bda51ee17d2df95e246a AS base
ARG NODE_VERSION
ARG PNPM_VERSION
COPY --from=node /opt/node /opt/node
# A build or a server must not report telemetry to Vercel.
ENV PATH=/opt/node/bin:$PATH NEXT_TELEMETRY_DISABLED=1
RUN test -n "$PNPM_VERSION" && npm install --global "pnpm@$PNPM_VERSION" && npm cache clean --force \
  && [ "$(node --version)" = "v$NODE_VERSION" ] && [ "$(pnpm --version)" = "$PNPM_VERSION" ]
WORKDIR /app

# inputs: what an install reads: the manifest, the lockfile, the patches and the native guard's files.
FROM base AS inputs
COPY package.json pnpm-lock.yaml ./
COPY patches ./patches
COPY scripts/native-installed.mjs scripts/native-package.mjs ./scripts/

# build: the frozen install with lifecycle scripts, pnpm build, and the environment check compiled from
# src/shared/env.ts by the repository's TypeScript compiler.
FROM inputs AS build
RUN pnpm install --frozen-lockfile
COPY . .
# Remove maps before COPY: a deletion in the runtime stage would leave source text in a saved layer.
RUN pnpm build && rm -rf .next/cache \
  && find .next/server .next/build -name '*.map' -delete \
  && sh scripts/deploy/env-check-build.sh env-check
# Keep an importable copy of the production port for the mounted offline driver.
# The source uses extensionless imports, so emit CommonJS as for the environment check.
RUN node node_modules/typescript/bin/tsc --module commonjs --target es2022 --strict --skipLibCheck \
  --types node --rootDir src/contexts/ai --outDir material src/contexts/ai/infrastructure/material-reader.ts \
  && printf '%s\n' '{"type":"commonjs"}' > material/package.json \
  && sha256sum scripts/material-image-reader.mjs | cut -d' ' -f1 > material/reader.sha256 \
  && test -s material/reader.sha256

# Keep the converter independent of application sources and the pnpm lockfile.
FROM base AS converter
COPY scripts/material-image-records.sh /opt/material/verify.sh
RUN --mount=type=bind,from=node,source=/etc/ssl/certs/ca-certificates.crt,target=/etc/ssl/certs/ca-certificates.crt \
    --mount=type=bind,source=scripts/material-image-install.sh,target=/tmp/install.sh \
    /bin/bash /tmp/install.sh

# runtime: the production dependencies, installed with lifecycle scripts disabled, cleared of the
# development dependencies that production packages name as peers by prune-dev-dependencies.mjs (bound
# for this step only, not kept), and verified by pnpm native:installed; either fails the build when it
# fails. Then the build output; the migrations and their runner; the environment check, run as
# `node env-check/scripts/deploy/env-check.js`.
FROM converter AS runtime
COPY --from=launcher /out/ /opt/material/
COPY --from=inputs /app/ /app/
RUN --mount=type=bind,source=scripts/deploy/prune-dev-dependencies.mjs,target=/tmp/prune.mjs \
  pnpm install --prod --frozen-lockfile --ignore-scripts --store-dir /tmp/pnpm-store \
  && rm -rf /tmp/pnpm-store && node /tmp/prune.mjs /app && pnpm native:installed
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin mindsprout
COPY next.config.ts ./
COPY db/migrations ./db/migrations
COPY scripts/db-migrate.mjs ./scripts/
COPY --from=build /app/env-check ./env-check
COPY --from=build /app/material ./material
COPY --from=build /app/.next ./.next
# next start writes its runtime cache under .next/cache; the rest of /app stays root's, read-only.
RUN install -d -o mindsprout -g mindsprout .next/cache
USER mindsprout
RUN --network=none --mount=type=bind,source=scripts/material-image-inventory.sh,target=/tmp/inventory.sh /bin/sh /tmp/inventory.sh
# The environment check reads NODE_ENV as the server does: next start runs in production.
ENV NODE_ENV=production
EXPOSE 3000
# A first boot of next start takes longer than one interval.
HEALTHCHECK --start-period=30s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/healthz').then((r) => r.json()).then((b) => process.exit(b.status === 'ok' ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "node_modules/next/dist/bin/next", "start", "--port", "3000"]
