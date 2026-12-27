#!/usr/bin/env bash
# Run only against new containers. No operator credentials, fixed ports or shared volumes.
set -euo pipefail
cd -- "$(dirname -- "$0")/../../.."
[[ ${1:-} = ci || ${1:-} = upgrade ]] || exit 2
bash ops/host/check-engine.sh
scratch=$(mktemp -d "$PWD/output/validation.XXXXXXXX")
pg=""
s3=""
cleanup() {
  local result=$?
  if [[ -n "$s3" ]]; then docker rm -fv "$s3" >/dev/null || result=1; fi
  if [[ -n "$pg" ]]; then docker rm -fv "$pg" >/dev/null || result=1; fi
  rm -rf -- "${scratch:?}"
  exit "$result"
}
trap cleanup EXIT
GITHUB_STEP_SUMMARY='' GITHUB_OUTPUT="$scratch/meta" node ops/release/wiki-release.mjs --dry-run --verify >/dev/null
archive=$(sed -n 's/^archive=//p' "$scratch/meta")
baseline=$(sed -n 's/^baseline=//p' "$scratch/meta")
git archive "$baseline" plugins/wiki/migrations | tar -xf - -C "$scratch"

export POSTGRES_PASSWORD
POSTGRES_PASSWORD=$(openssl rand -hex 24)
run=$(openssl rand -hex 16)
pg=$(docker run -d --label "wiki.check=$run" -e POSTGRES_PASSWORD -e POSTGRES_DB=wiki_import \
  --tmpfs /var/lib/postgresql/data -p 127.0.0.1::5432 postgres:16-alpine)
for attempt in {1..60}; do
  if docker exec "$pg" pg_isready -qh 127.0.0.1 -U postgres; then break; fi
  if [[ $attempt = 60 ]]; then echo "PostgreSQL did not start." >&2; exit 1; fi
  sleep 1
done
address=$(docker port "$pg" 5432/tcp)
export WIKI_TEST_DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@$address/postgres"
unset POSTGRES_PASSWORD
# Exercise the exact packaged installer against the isolated server above.
(
  export WIKI_PASSWORD
  WIKI_PASSWORD=$(openssl rand -hex 24)
  docker exec -i -e WIKI_PASSWORD "$pg" psql -X -U postgres < ops/install/provision.sql
  export WIKI_DATABASE_URL="postgresql://wiki:$WIKI_PASSWORD@$address/wiki"
  unset WIKI_PASSWORD
  tar -xzf "output/wiki-release/$archive" -C "$scratch"
  # Unsupported combinations must fail argument parsing before reading database settings.
  reject_flags() {
    if env -i PATH="$PATH" node "$scratch/package/dist/migrate.mjs" "$@" >"$scratch/flags" 2>&1; then
      echo "Unexpected acceptance of unsupported installer flags" >&2
      exit 1
    fi
    grep -Fq 'Error: Usage: node dist/migrate.mjs' "$scratch/flags"
  }
  reject_flags --install-v2
  reject_flags --install --install
  install_sql() { docker exec "$pg" psql -X -v ON_ERROR_STOP=1 -At -U wiki -d wiki -c "$1"; }
  install_wiki() { node "$scratch/package/dist/migrate.mjs" --install; }
  expect_refusal() {
    if install_wiki >"$scratch/rejection" 2>&1; then
      echo "Unexpected startup with an incomplete installation" >&2
      exit 1
    fi
    grep -Fq "$1" "$scratch/rejection"
  }
  last=015_revalidate_collaboration.sql
  mv "$scratch/package/migrations/$last" "$scratch/$last"
  expect_refusal 'Incomplete installation migrations'
  [[ $(install_sql "SELECT to_regclass('wiki_migration') IS NULL") = t ]]
  mv "$scratch/$last" "$scratch/package/migrations/$last"
  install_wiki
  install_wiki
  install_sql 'ALTER VIEW wiki_material_head RENAME TO missing_view'
  expect_refusal 'Database requires a maintenance review'
  install_sql 'ALTER VIEW missing_view RENAME TO wiki_material_head;
    ALTER TABLE wiki_document_link RENAME COLUMN target_project_id TO missing_column'
  expect_refusal 'Database requires a maintenance review'
  install_sql 'ALTER TABLE wiki_document_link RENAME COLUMN missing_column TO target_project_id;
    ALTER TABLE wiki_page DISABLE TRIGGER wiki_task_projection_changed'
  expect_refusal 'Database requires a maintenance review'
  install_sql 'ALTER TABLE wiki_page ENABLE TRIGGER wiki_task_projection_changed;
    ALTER TABLE wiki_collaboration DROP CONSTRAINT wiki_collaboration_pkey'
  expect_refusal 'Database requires a maintenance review'
  install_sql 'ALTER TABLE wiki_collaboration ADD PRIMARY KEY (workspace_id,project_id,page_id);
    ALTER TABLE wiki_tag DROP CONSTRAINT wiki_tag_workspace_id_project_id_name_key_key'
  expect_refusal 'Database requires a maintenance review'
  install_sql 'ALTER TABLE wiki_tag ADD UNIQUE (workspace_id,project_id,name_key)'
  install_wiki
  echo "PASS: Packed startup rejects missing SQL and partial restores, then recovers."
)
if [[ $1 = ci ]]; then
  s3=$(docker run -d --label "wiki.check=$run" -p 127.0.0.1::5000 ghcr.io/getmoto/motoserver:5.2.7@sha256:9d6a02f85c40484818cece7a5f54cb27ca4a5eabcfe395c8da1462dcd4997219)
  address=$(docker port "$s3" 5000/tcp)
  export WIKI_TEST_S3_ENDPOINT="http://$address" WIKI_TEST_S3_BUCKET=wiki-test
  export WIKI_TEST_S3_ACCESS_KEY=wiki-test WIKI_TEST_S3_SECRET_KEY
  WIKI_TEST_S3_SECRET_KEY=$(openssl rand -hex 24)
  curl -q --noproxy '*' -fsS --retry 20 --retry-all-errors --retry-delay 1 "$WIKI_TEST_S3_ENDPOINT/" -o /dev/null
  node plugins/wiki/scripts/smoke-import.mjs "$run" "$pg" "$s3"
  curl -q --noproxy '*' -fsS -X PUT "$WIKI_TEST_S3_ENDPOINT/$WIKI_TEST_S3_BUCKET"
  pnpm test
fi

# Match the server major version even when no PostgreSQL tools are installed locally.
endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
for tool in psql pg_dump pg_restore; do
  printf '#!/bin/bash\nexec docker --host %q exec -i -e PGHOST=127.0.0.1 -e PGPORT=5432 -e PGUSER -e PGPASSWORD %s %s "$@"\n' "$endpoint" "$pg" "$tool" >"$scratch/$tool"
  chmod 700 "$scratch/$tool"
done
PATH="$scratch:$PATH" node ops/checks/host/check-migration-safety.mjs "output/wiki-release/$archive" "$pg"
PATH="$scratch:$PATH" node ops/checks/host/check-label-cutover.mjs "output/wiki-release/$archive" "$pg"
PATH="$scratch:$PATH" node ops/checks/host/check-wiki-upgrade.mjs "output/wiki-release/$archive" "$scratch/plugins/wiki/migrations"
(cd output/wiki-release && shasum -a 256 -c SHA256SUMS)
