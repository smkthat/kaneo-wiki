#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
bash ops/host/check-engine.sh
state="$PWD/output/dev"
# One checkout must never stop or migrate another checkout's project.
project="wiki-dev-$(printf '%s' "$PWD" | shasum -a 256 | cut -c1-12)"
unset COMPOSE_PROFILES DEV_DB_SECRET DEV_WIKI_SECRET DEV_AUTH_SECRET DEV_S3_SECRET DEV_BUCKET
compose() {
  docker compose -p "$project" -f ops/dev/compose.dev.yml --env-file "$state/.env" "$@"
}
case "${1:-}" in
  stop) compose stop; exit ;;
  logs) compose logs --tail 100; exit ;;
  start) ;;
  *) echo "Usage: bash ops/dev/dev.sh start|stop|logs" >&2; exit 2 ;;
esac
bash ops/host/check-image.sh
revision=$(node --input-type=module -e 'import { revision } from "./ops/install/policy.mjs"; console.log(revision)')
mkdir -p "$state"
if [[ ! -f "$state/.env" ]]; then
  if [[ -n $(docker volume ls -q --filter "label=com.docker.compose.project=$project") ]]; then
    echo "Restore output/dev/.env before reconnecting existing development volumes." >&2
    exit 1
  fi
  (umask 077; set -C
    {
      echo "DEV_HOST_REVISION=$revision"
      for secret in DB WIKI S3 AUTH; do
        printf 'DEV_%s_SECRET=%s\n' "$secret" "$(openssl rand -hex 32)"
      done
    } > "$state/.env")
fi
if [[ $(sed -n 's/^DEV_HOST_REVISION=//p' "$state/.env") != "$revision" ]]; then
  echo "Development host revision mismatch. Use the original checkout or a new directory." >&2
  exit 1
fi
case "${WIKI_DEV_FILES:-1}" in
  0) compose stop storage ;;
  1)
    export DEV_BUCKET=wiki-dev
    compose up -d --wait storage
    curl --retry 20 --retry-all-errors --retry-delay 1 -fsS http://127.0.0.1:43883/minio/health/ready
    # shellcheck disable=SC2016 # Resolve credentials inside the container.
    compose exec -T storage sh -ec '
      mc alias set dev http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
      mc mb --ignore-existing dev/wiki-dev >/dev/null'
    ;;
  *) echo "Use WIKI_DEV_FILES=0 or 1." >&2; exit 2 ;;
esac
compose up -d --wait postgres
password=$(sed -n 's/^DEV_WIKI_SECRET=//p' "$state/.env")
[[ $password =~ ^[0-9a-f]{64}$ ]]
compose exec -T postgres psql -v ON_ERROR_STOP=1 -U kaneo <<SQL
SELECT 'CREATE ROLE wiki LOGIN PASSWORD ''$password''' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='wiki') \gexec
SELECT 'CREATE DATABASE wiki OWNER wiki' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname='wiki') \gexec
REVOKE CONNECT ON DATABASE kaneo FROM PUBLIC;
SQL
compose stop kaneo
WIKI_CHECK_HOST=1 CHECK_RUNTIME="$state/runtime" bash ops/checks/host/install-packed.sh "output/wiki-release/$(awk '{print $2}' output/wiki-release/SHA256SUMS)"
compose run --rm --no-deps kaneo node /opt/wiki/policy.mjs
compose run --rm --no-deps kaneo node /kaneo/node_modules/kaneo-plugin-wiki/dist/migrate.mjs
compose up -d --wait --wait-timeout 120 kaneo
echo "Development host ready at http://127.0.0.1:43881"
