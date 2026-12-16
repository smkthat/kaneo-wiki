#!/usr/bin/env bash
set -euo pipefail
host=kaneo-wiki-host:91e5d74f
sha=91e5d74fee1be5693c86c91e1328d32a2369b928
revision=$(docker image inspect "$host" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
if [[ "$revision" != "$sha" ]]; then
  echo "Rebuild $host from the pinned source with the revision label. See docs/development/host-check.md." >&2
  exit 1
fi
echo "$host"
