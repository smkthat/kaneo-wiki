#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/../../.."
if [[ $# -ne 1 || ${WIKI_CHECK_HOST:-} != 1 || -z ${CHECK_RUNTIME:-} ]]; then
  echo "Usage: WIKI_CHECK_HOST=1 CHECK_RUNTIME=<directory> bash ops/checks/host/install-packed.sh <wiki-package.tgz>" >&2
  exit 2
fi
runtime="$CHECK_RUNTIME"
artifact=$(realpath "$1")
# npm caches local builds of the same version by tarball path.
checksum=$(shasum -a 256 "$artifact" | cut -d' ' -f1)
mkdir -p "$runtime/.artifacts"
cp -- "$artifact" "$runtime/.artifacts/wiki-$checksum.tgz"
cp -- ops/host/kaneo.config.mjs "$runtime/kaneo.config.mjs"
cd "$runtime"
[ -f package.json ] || printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --ignore-scripts --save-exact --no-audit --no-fund "./.artifacts/wiki-$checksum.tgz"
if [[ -n ${WIKI_CHECK_EXACT_ENGINE:-} ]]; then
  node -e '
    const pkg = require("./node_modules/kaneo-plugin-wiki/package.json");
    if (pkg.engines?.kaneo !== process.env.WIKI_CHECK_EXACT_ENGINE) {
      console.error("Installed Wiki must declare the exact pinned engines.kaneo version.");
      process.exit(1);
    }
  '
fi
