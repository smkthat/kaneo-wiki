#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
if [ "$#" -ne 1 ]; then
  echo "Usage: bash ops/install-packed.sh <wiki-package.tgz>" >&2
  exit 2
fi
artifact=$(realpath "$1")
# npm caches local builds of the same version by tarball path.
checksum=$(shasum -a 256 "$artifact" | cut -d' ' -f1)
mkdir -p ops/runtime/.artifacts
cp -- "$artifact" "ops/runtime/.artifacts/wiki-$checksum.tgz"
cp -- ops/kaneo.config.mjs ops/runtime/kaneo.config.mjs
cd ops/runtime
[ -f package.json ] || printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --ignore-scripts --save-exact --no-audit --no-fund "./.artifacts/wiki-$checksum.tgz"
