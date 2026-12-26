#!/usr/bin/env bash
# The pinned and disposable VM entries validate the image before sourcing this library.
# Each invocation owns a separate subshell, EXIT trap, runtime and Compose project.
run_host() (
  local suite=$1 browser=ops/checks/browser/check-browser.mjs
  shift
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
  if [[ $suite = published ]]; then
    read -r digest source_sha < <(node --input-type=module -e '
      import {profile} from "./ops/checks/compatibility/monitor.mjs";
      console.log(profile.digest, profile.browserSource);
    ')
    [[ $(shasum -a 256 "$1" | cut -d' ' -f1) = "$digest" ]] || exit 1
    export GIT_NO_REPLACE_OBJECTS=1 GIT_NO_LAZY_FETCH=1
    [[ $(git rev-parse --verify "${source_sha}^{commit}") = "$source_sha" ]] || exit 1
    git archive "$source_sha" ops/checks/browser | tar -xf - -C "$scratch"
    browser="$scratch/$browser"
  fi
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
  docker compose run --rm --no-deps kaneo node /kaneo/node_modules/kaneo-plugin-wiki/dist/migrate.mjs
  if [[ $suite = published ]]; then
    docker compose run --rm --no-deps kaneo kaneo plugin check | node ops/checks/compatibility/check-cli.mjs
  else
    docker compose run --rm --no-deps kaneo kaneo plugin check
  fi
  docker compose up -d --wait --wait-timeout 120 kaneo
  if [[ "${WIKI_CHECK_BROWSER:-}" = 1 ]]; then
    node ops/checks/host/host-fixture.mjs "$scratch/users.json"
    node "$browser" "$scratch/users.json"
  else
    node ops/checks/host/host-fixture.mjs ${WIKI_CHECK_FIXTURE:+"${WIKI_CHECK_FIXTURE}"}
  fi
  if [[ "${WIKI_CHECK_PAUSE:-}" = 1 ]]; then
    echo "Check http://127.0.0.1:42881 in a browser. Press Enter to stop the disposable host."
    read -r
  fi
)
