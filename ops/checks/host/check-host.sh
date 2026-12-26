#!/usr/bin/env bash
# Run only a trusted local archive in a fresh, isolated Compose project.
set -euo pipefail
cd -- "$(dirname -- "$0")/../../.."
if [[ $# -lt 1 || $# -gt 2 || ( $# -eq 2 && "$2" != "--files" ) ]]; then
  echo "Usage: bash ops/checks/host/check-host.sh <wiki-package.tgz> [--files]" >&2
  exit 2
fi

export WIKI_CHECK_EXACT_ENGINE
WIKI_CHECK_EXACT_ENGINE=$(node --input-type=module -e 'import {engine} from "./ops/install/policy.mjs"; console.log(engine)')
bash ops/host/check-engine.sh
export WIKI_CHECK_HOST=1
export CHECK_HOST_IMAGE
CHECK_HOST_IMAGE=$(bash ops/host/check-image.sh)
source ops/checks/host/run-host.sh
run_host standard "$@"
