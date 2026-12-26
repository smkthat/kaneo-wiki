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
export COMPOSE_PROJECT_NAME
COMPOSE_PROJECT_NAME="wiki-check-$(openssl rand -hex 6)"
export COMPOSE_FILE="$PWD/ops/checks/host/compose.check.yml"
unset COMPOSE_PROFILES
export CHECK_DB_PASSWORD CHECK_WIKI_PASSWORD CHECK_S3_SECRET CHECK_AUTH_SECRET CHECK_RUNTIME
CHECK_DB_PASSWORD=$(openssl rand -hex 24)
CHECK_WIKI_PASSWORD=$(openssl rand -hex 24)
CHECK_S3_SECRET=$(openssl rand -hex 24)
CHECK_AUTH_SECRET=$(openssl rand -hex 32)
mkdir -p output
scratch=$(mktemp -d "$PWD/output/host-check.XXXXXXXX")
CHECK_RUNTIME="$scratch/runtime"
started=0
cleanup() {
  local result=$?
  if [[ $started = 1 ]]; then
    docker compose down --timeout 5 || result=1
  fi
  # Never remove the operator's runtime or a directory supplied by the caller.
  rm -rf -- "${scratch:?}"
  exit "$result"
}
trap cleanup EXIT
mkdir -m 755 "$CHECK_RUNTIME"
export WIKI_PILOT_FILES=0 CHECK_BUCKET=""
bash ops/checks/host/install-packed.sh "$1"
if [[ "${2:-}" = "--files" ]]; then
  export COMPOSE_PROFILES=files WIKI_PILOT_FILES=1 CHECK_BUCKET=wiki-check
fi
started=1
docker compose up -d --wait postgres
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U kaneo <<SQL
CREATE ROLE wiki LOGIN PASSWORD '$CHECK_WIKI_PASSWORD';
CREATE DATABASE wiki OWNER wiki;
REVOKE CONNECT ON DATABASE kaneo FROM PUBLIC;
SQL

if [[ "$WIKI_PILOT_FILES" = 1 ]]; then
  docker compose up -d moto
  curl -fsS --retry 20 --retry-all-errors --retry-delay 1 -X PUT http://127.0.0.1:42883/wiki-check
fi
docker compose run --rm --no-deps kaneo kaneo plugin check
docker compose run --rm --no-deps kaneo node /kaneo/node_modules/kaneo-plugin-wiki/dist/migrate.mjs
docker compose up -d --wait --wait-timeout 120 kaneo
if [[ "${WIKI_CHECK_BROWSER:-}" = 1 ]]; then
  node ops/checks/host/host-fixture.mjs "$scratch/users.json"
  node ops/checks/browser/check-browser.mjs "$scratch/users.json"
else
  node ops/checks/host/host-fixture.mjs ${WIKI_CHECK_FIXTURE:+"${WIKI_CHECK_FIXTURE}"}
fi
if [[ "${WIKI_CHECK_PAUSE:-}" = 1 ]]; then
  echo "Check http://127.0.0.1:42881 in a browser. Press Enter to stop the disposable host."
  read -r
fi
