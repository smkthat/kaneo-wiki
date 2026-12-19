#!/usr/bin/env bash
# These helpers mount local directories and make requests on loopback.
set -euo pipefail
endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
if [[ "$endpoint" != unix://* || ${DOCKER_HOST:-unix://} != unix://* ]]; then
  echo "Select a local Docker Engine and unset any remote DOCKER_HOST." >&2
  exit 1
fi
