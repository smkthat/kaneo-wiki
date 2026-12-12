#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
# Grant permissions only in the local pilot Compose environment.
docker compose -f ops/compose.yml exec -T minio sh -ec '
  mc alias set pilot http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
  mc mb --ignore-existing pilot/wiki-pilot >/dev/null
  mc admin user add pilot wiki-plugin-pilot wiki-plugin-local-pilot-secret >/dev/null
  mc admin policy create pilot wiki-plugin-pilot /etc/wiki-policy.json >/dev/null
  mc admin policy attach pilot wiki-plugin-pilot --user wiki-plugin-pilot >/dev/null
  printf "%s\n" "Configured the private bucket and permissions for wiki/*."
'
