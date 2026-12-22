#!/bin/sh
# scripts/deploy/env-check-build.sh OUT: compiles the environment check of design D2 (env-check.ts and
# src/shared/env.ts as they are) into OUT with the repository's TypeScript compiler, run from the
# repository root. The Dockerfile's build stage runs it, and so does build.test.sh. The check is then
# `node OUT/scripts/deploy/env-check.js`, run where zod resolves. Passing files makes tsc ignore
# tsconfig.json, so every option is here; CommonJS because env.ts imports ./canonical-base64 without
# an extension, which Node resolves for require only.
set -eu
node node_modules/typescript/bin/tsc --module commonjs --target es2022 --strict --skipLibCheck \
  --types node --rootDir . --outDir "$1" scripts/deploy/env-check.ts
echo '{ "type": "commonjs" }' >"$1/package.json"
