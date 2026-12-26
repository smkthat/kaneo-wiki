#!/usr/bin/env bash
# Rehearse the published profile on the published reference image, never a release candidate.
set -euo pipefail
cd -- "$(dirname -- "$0")/../../.."
[[ $# = 1 ]] || { echo "Expected the published Wiki archive." >&2; exit 2; }
bash ops/host/check-engine.sh
export WIKI_CHECK_HOST=1 CHECK_HOST_IMAGE
sha=$(node --input-type=module -e '
  import {profile} from "./ops/checks/compatibility/monitor.mjs";
  console.log(profile.referenceSource);
')
CHECK_HOST_IMAGE="kaneo-wiki-host:${sha:0:8}"
revision=$(docker image inspect "$CHECK_HOST_IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
if [[ ! $sha =~ ^[0-9a-f]{40}$ || $revision != "$sha" ]]; then
  echo "Rebuild the Wiki 0.4.1 reference from its pinned source with the full revision label." >&2
  exit 1
fi
unset WIKI_CHECK_PAUSE WIKI_CHECK_FIXTURE WIKI_CHECK_BROWSER
source ops/checks/host/run-host.sh
run_host published "$1"
export WIKI_CHECK_BROWSER=1
run_host published "$1" --files
