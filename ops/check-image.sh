#!/usr/bin/env bash
set -euo pipefail
host=kaneo-wiki-host:ed9a40fb
sha=ed9a40fb66dfc2a756e1023b294033dfd0b57017
revision=$(docker image inspect "$host" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
if [[ "$revision" != "$sha" ]]; then
  echo "Rebuild $host from the pinned source with the revision label. See docs/development/host-check.md." >&2
  exit 1
fi
echo "$host"
