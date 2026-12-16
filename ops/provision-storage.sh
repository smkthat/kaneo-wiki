#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
# Bootstrap a new store only. Existing users keep their current policy.
bash ops/check-engine.sh
compose=(docker compose --env-file ops/.env -p "${PILOT_PROJECT:?Select the local pilot}" -f ops/compose.yml)
id=$("${compose[@]}" ps -q minio)
files=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "${id:?Start pilot MinIO first}")
case "$files" in
  "$PWD/ops/compose.yml"|"$PWD/ops/compose.yml,$PWD/ops/compose.split.yml") ;;
  *) echo "Select MinIO from this pilot checkout." >&2; exit 1 ;;
esac
docker exec -i "$id" sh -euc '
  mc alias set pilot http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
  users=$(mc admin user list pilot)
  case "$users" in
    *wiki-plugin-pilot*) echo "The Wiki storage user already exists." >&2; exit 1 ;;
  esac
  mc mb --ignore-existing pilot/wiki-pilot >/dev/null
  mc admin user add pilot wiki-plugin-pilot "$PILOT_WIKI_S3_SECRET" >/dev/null
  mc admin policy create pilot wiki-plugin-pilot /etc/wiki-policy.json >/dev/null
  mc admin policy attach pilot wiki-plugin-pilot --user wiki-plugin-pilot >/dev/null
  printf "%s\n" "Configured the private bucket and permissions for wiki/*."
'
