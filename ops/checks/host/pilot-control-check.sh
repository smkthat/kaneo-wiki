#!/usr/bin/env bash
# Only generated projects, credentials, mounts and data. No published ports.
set -euo pipefail
cd -- "$(dirname -- "$0")/../../.."
bash ops/host/check-engine.sh
export PILOT_HOST_IMAGE
PILOT_HOST_IMAGE=$(bash ops/host/check-image.sh --id)
export PILOT_ARCHIVE PILOT_SHA256 PILOT_PROJECT PILOT_BACKUP CHECK_SECRET
PILOT_ARCHIVE=$(realpath "${1:?Pass a trusted packed Wiki archive}")
baseline=$(realpath "${2:-$PILOT_ARCHIVE}")
PILOT_SHA256=$(shasum -a 256 "$PILOT_ARCHIVE" | cut -d' ' -f1)
PILOT_PROJECT="wiki-control-$(openssl rand -hex 12)"
CHECK_SECRET=$(openssl rand -hex 24)
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES CHECK_RUNTIME WIKI_CHECK_HOST
mkdir -p output
scratch=$(mktemp -d "$PWD/output/check-pilot.XXXXXXXX")
for file in ops/checks/host/install-packed.sh ops/host/kaneo.config.mjs ops/install/policy.mjs ops/pilot/pilot-control.mjs; do
  mkdir -p "$scratch/$(dirname "$file")"
  cp "$file" "$scratch/$file"
done
cd "$scratch"
PILOT_BACKUP="$PWD/output/snapshot"
mkdir output
cp "$PILOT_ARCHIVE" output/candidate.tgz
PILOT_ARCHIVE="$PWD/output/candidate.tgz"
cat > ops/compose.yml <<'YAML'
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: kaneo
      POSTGRES_PASSWORD: ${CHECK_SECRET:?}
    volumes: [pilot-pg:/var/lib/postgresql/data]
    healthcheck:
      test: [CMD, pg_isready, -h, 127.0.0.1, -U, kaneo]
      interval: 1s
      retries: 45
  minio:
    image: minio/minio:RELEASE.2025-09-07T16-13-09Z
    command: server /data
    environment:
      MINIO_ROOT_USER: fixture
      MINIO_ROOT_PASSWORD: ${CHECK_SECRET:?}
    volumes: [pilot-objects:/data]
  kaneo:
    image: ${PILOT_HOST_IMAGE:?}
    pull_policy: never
    environment:
      KANEO_CLIENT_URL: http://localhost:5173
      DATABASE_URL: postgresql://kaneo:${CHECK_SECRET:?}@postgres/kaneo
      WIKI_DATABASE_URL: postgresql://wiki:${CHECK_SECRET:?}@postgres/wiki
      AUTH_SECRET: ${CHECK_SECRET:?}
      WIKI_S3_ENDPOINT: http://minio:9000
      WIKI_S3_BUCKET: fixture
      WIKI_S3_ACCESS_KEY_ID: fixture
      WIKI_S3_SECRET_ACCESS_KEY: ${CHECK_SECRET:?}
      KANEO_CONFIG: /kaneo/kaneo.config.mjs
    volumes: [./runtime:/kaneo:ro, ./install/policy.mjs:/opt/wiki/policy.mjs:ro]
    command: ["/bin/sh", "-ec", "node /opt/wiki/policy.mjs && exec /usr/local/bin/kaneo-entrypoint.sh"]
    healthcheck:
      interval: 2s
      retries: 30
volumes:
  pilot-pg:
  pilot-objects:
YAML

pilot() { docker compose -p "$PILOT_PROJECT" -f ops/compose.yml "$@"; }
restore() { docker compose -p "$PILOT_PROJECT-restore" -f ops/compose.yml "$@"; }
consumer=""
cleanup() {
  local result=$?
  if [[ -n "$consumer" ]]; then docker rm -v "$consumer" || result=1; fi
  restore down --volumes --timeout 5 || result=1
  pilot down --volumes --timeout 5 || result=1
  rm -rf -- "${scratch:?}"
  exit "$result"
}
trap cleanup EXIT

control() { node ops/pilot/pilot-control.mjs "$@"; }
refuses() {
  if control "$@" > output/refusal.log 2>&1 || grep -q "$CHECK_SECRET" output/refusal.log; then
    echo "Expected a safe refusal." >&2
    exit 1
  fi
}
assert_history() {
  "$1" exec -T postgres psql -U wiki -Atc "SELECT asset_ids[1] FROM wiki_revision_material WHERE revision=1" | grep -qx old
  # shellcheck disable=SC2016 # Resolve credentials inside MinIO.
  "$1" exec -T minio sh -ec '
    mc alias set fixture http://127.0.0.1:9000 fixture "$MINIO_ROOT_PASSWORD" >/dev/null
    mc cat fixture/fixture/wiki/old
  ' | grep -qx historical
}

WIKI_CHECK_HOST=1 CHECK_RUNTIME="$scratch/ops/runtime" bash ops/checks/host/install-packed.sh "$baseline"
pilot up -d --wait --pull never postgres minio
pilot exec -T postgres psql -U kaneo -v ON_ERROR_STOP=1 <<SQL
CREATE ROLE wiki LOGIN PASSWORD '$CHECK_SECRET';
CREATE DATABASE wiki OWNER wiki;
SQL
pilot run --rm --no-deps kaneo node /opt/wiki/policy.mjs
pilot run --rm --no-deps kaneo node /kaneo/node_modules/kaneo-plugin-wiki/dist/migrate.mjs
# shellcheck disable=SC2016 # Resolve credentials inside MinIO.
pilot exec -T minio sh -ec '
  mc alias set fixture http://127.0.0.1:9000 fixture "$MINIO_ROOT_PASSWORD" >/dev/null
  mc mb fixture/fixture
  printf historical | mc pipe fixture/fixture/wiki/old
'
pilot exec -T postgres psql -U wiki -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO wiki_page (workspace_id, project_id, id, position, title, content, revision)
  VALUES ('w','p','page',0,'Notes','Current',2);
INSERT INTO wiki_revision (workspace_id, project_id, page_id, revision, title, content)
  VALUES ('w','p','page',1,'Notes','Old'),('w','p','page',2,'Notes','Current');
INSERT INTO wiki_asset (workspace_id,project_id,page_id,id,filename,mime_type,size,object_key,status,linked)
  VALUES ('w','p','page','old','old','text/plain',10,'wiki/old','ready',false);
INSERT INTO wiki_revision_material (workspace_id,project_id,page_id,revision,asset_ids,task_ids,documents)
  VALUES ('w','p','page',1,'{old}','{}','[]');
SQL
pilot up -d --wait --pull never kaneo
control status
refuses backup
test ! -e "$PILOT_BACKUP"
pilot stop kaneo
pilot stop postgres minio
control status
refuses update
control backup
PILOT_PROJECT="" refuses update
PILOT_SHA256=$(printf '%064d' 0) refuses update
mkdir -p output/package/dist
cp ops/runtime/node_modules/kaneo-plugin-wiki/package.json output/package/
touch output/package/dist/migrate.mjs
tar -czf output/incomplete.tgz -C output package
PILOT_ARCHIVE=output/incomplete.tgz PILOT_SHA256=$(shasum -a 256 output/incomplete.tgz | cut -d' ' -f1) refuses update
grep -q "Installed migrations" output/refusal.log
for source in "type=bind,src=$PWD/ops/runtime" "type=volume,src=${PILOT_PROJECT}_pilot-pg" "type=volume,src=${PILOT_PROJECT}_pilot-objects"; do
  consumer=$(docker create --pull never --network none --mount "$source,dst=/shared,readonly" "$PILOT_HOST_IMAGE")
  refuses update
  grep -q "must be exclusive" output/refusal.log
  docker rm -v "$consumer" >/dev/null
  consumer=""
done
cp "$PILOT_BACKUP/manifest.json" output/original.json
node -e 'const fs=require("node:fs"), p="output/snapshot/manifest.json", m=JSON.parse(fs.readFileSync(p));
  m.identity.project="other"; fs.writeFileSync(p,JSON.stringify(m))'
refuses update
cp output/original.json "$PILOT_BACKUP/manifest.json"
mv "$PILOT_BACKUP/minio.tar" output/held
refuses update
printf broken > "$PILOT_BACKUP/minio.tar"
refuses update
node -e 'const fs=require("node:fs"), p="output/snapshot/manifest.json", m=JSON.parse(fs.readFileSync(p));
  m.hashes.minio=require("node:crypto").createHash("sha256").update("broken").digest("hex"); fs.writeFileSync(p,JSON.stringify(m))'
refuses update
mv output/original.json "$PILOT_BACKUP/manifest.json"
mv output/held "$PILOT_BACKUP/minio.tar"
test -z "$(pilot ps -q)"
test -z "$(find output -type d -name 'pilot-*')"

# Even valid SQL and an exact engine cannot make a broken plugin load.
mkdir output/broken
tar -xzf "$PILOT_ARCHIVE" -C output/broken
mv output/broken/package/dist/index.js output/broken/disabled.js
printf 'SELECT 1;\n' > output/broken/package/migrations/999_refused.sql
tar -czf output/broken.tgz -C output/broken package
PILOT_ARCHIVE=output/broken.tgz PILOT_SHA256=$(shasum -a 256 output/broken.tgz | cut -d' ' -f1) refuses update
grep -q "staged runtime" output/refusal.log
test -z "$(pilot ps -q)"
PILOT_BACKUP="$PWD/output/after-refusal" control backup
cmp "$PILOT_BACKUP/postgres.tar" output/after-refusal/postgres.tar
cmp "$PILOT_BACKUP/kaneo.tar" output/after-refusal/kaneo.tar

restore create --pull never postgres minio
mkdir output/restored
tar -xf "$PILOT_BACKUP/kaneo.tar" -C output/restored
cmp output/restored/kaneo.config.mjs ops/host/kaneo.config.mjs
cmp output/restored/node_modules/kaneo-plugin-wiki/dist/migrate.mjs ops/runtime/node_modules/kaneo-plugin-wiki/dist/migrate.mjs
docker cp -a - "$(restore ps -aq postgres):/var/lib/postgresql/data" < "$PILOT_BACKUP/postgres.tar"
docker cp -a - "$(restore ps -aq minio):/data" < "$PILOT_BACKUP/minio.tar"
restore up -d --wait --pull never postgres minio
assert_history restore
control update
control status
pilot exec -T postgres psql -U wiki -Atc "SELECT count(*) FROM wiki_migration WHERE name='999_refused.sql'" | grep -qx 0
cmp "$PILOT_ARCHIVE" "ops/runtime/.artifacts/wiki-$PILOT_SHA256.tgz"
assert_history pilot
echo "Pilot refusal, cold restore, historical attachment and update checks passed."
