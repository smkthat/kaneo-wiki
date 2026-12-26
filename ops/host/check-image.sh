#!/usr/bin/env bash
set -euo pipefail
host=kaneo-wiki-host:b93f839e
sha=b93f839e648ecf644f1d4af6c4e1ce268ebb5b51
if [[ $# -gt 1 || ( $# -eq 1 && $1 != --id ) ]]; then
  echo "Usage: bash ops/host/check-image.sh [--id]" >&2
  exit 2
fi
# Resolve both fields in a single inspection. A local tag can be reassigned.
metadata=$(docker image inspect "$host" --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}')
id=${metadata%% *}
if [[ ! $id =~ ^sha256:[0-9a-f]{64}$ || "$metadata" != "$id $sha" ]]; then
  echo "Rebuild $host from the pinned source with the revision label. See docs/development/host-check.md." >&2
  exit 1
fi
if [[ ${1:-} == --id ]]; then echo "$id"; else echo "$host"; fi
