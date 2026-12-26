#!/usr/bin/env bash
set -euo pipefail
host=kaneo-wiki-host:b93f839e
sha=b93f839e648ecf644f1d4af6c4e1ce268ebb5b51
revision=$(docker image inspect "$host" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
if [[ "$revision" != "$sha" ]]; then
  echo "Rebuild $host from the pinned source with the revision label. See docs/development/host-check.md." >&2
  exit 1
fi
echo "$host"
