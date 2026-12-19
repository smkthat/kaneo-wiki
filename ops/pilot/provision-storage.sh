#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
if [[ $# -gt 1 || ( $# -eq 1 && $1 != --resume ) ]]; then
  echo "Usage: bash ops/pilot/provision-storage.sh [--resume]" >&2
  exit 1
fi
bash ops/host/check-engine.sh
compose=(docker compose --env-file ops/.env -p "${PILOT_PROJECT:?Select the local pilot}" -f ops/compose.yml)
id=$("${compose[@]}" ps -q minio)
files=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "${id:?Start pilot MinIO first}")
case "$files" in
  "$PWD/ops/compose.yml"|"$PWD/ops/compose.yml,$PWD/ops/compose.split.yml") ;;
  *) echo "Select MinIO from this pilot checkout." >&2; exit 1 ;;
esac
volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$id")
if [[ $volume != "${PILOT_PROJECT}_pilot-objects" ]]; then
  echo "Select the original MinIO volume for this project." >&2
  exit 1
fi
store=(docker exec "$id")
"${store[@]}" cat /etc/wiki-policy.json | cmp - ops/minio-policy.json
# shellcheck disable=SC2016 # Resolve credentials inside the container.
"${store[@]}" sh -euc 'mc alias set pilot http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null'
# The text view can truncate names. Fail closed if the listing is incomplete.
has_wiki_name() {
  "${store[@]}" mc admin "$1" list pilot --json | node -e '
    const field = process.argv[1] === "user" ? "accessKey" : "policy";
    const rows = require("node:fs").readFileSync(0, "utf8").split("\n").filter(Boolean).map(JSON.parse);
    if (rows.some(row => row.status !== "success" || !row[field])) process.exit(1);
    console.log(rows.some(row => row[field] === "wiki-plugin-pilot"));
  ' "$1"
}
existing=$(has_wiki_name policy)
if [[ ${1:-} == --resume ]]; then
  # Authenticate before granting access. Discard the temporary client configuration.
  # shellcheck disable=SC2016 # Resolve credentials inside the container.
  "${store[@]}" sh -euc '
    mc stat pilot/wiki-pilot >/dev/null
    config=$(mktemp -d /tmp/wiki-minio.XXXXXXXX)
    trap "rm -rf -- $config" EXIT
    mc alias set --config-dir "$config" wiki http://127.0.0.1:9000 wiki-plugin-pilot "$PILOT_WIKI_S3_SECRET" >/dev/null
    mc admin user info pilot wiki-plugin-pilot --json
    mc admin policy entities pilot --policy wiki-plugin-pilot --json
    if [ "$1" = true ]; then mc admin policy info pilot wiki-plugin-pilot --json; fi
  ' sh "$existing" | node -e '
    const fs = require("node:fs");
    const assert = require("node:assert/strict");
    try {
      const [user, links, policy] = fs.readFileSync(0, "utf8").trim().split("\n").map(JSON.parse);
      assert.deepEqual(user, {status: "success", accessKey: "wiki-plugin-pilot", userStatus: "enabled"});
      assert.equal(links.status, "success");
      assert.equal(links.result.policyMappings, undefined);
      if (process.argv[1] === "true") {
        assert.equal(policy.status, "success");
        assert.equal(policy.policy, "wiki-plugin-pilot");
        const expected = JSON.parse(fs.readFileSync("ops/minio-policy.json", "utf8"));
        const actual = policy.policyInfo.Policy;
        // MinIO can reorder the action set.
        for (const rule of [expected, actual]) rule.Statement[0].Action.sort();
        assert.deepEqual(actual, expected);
      }
    } catch {
      console.error("Expected an unassigned Wiki user and a missing or unused matching policy.");
      process.exit(1);
    }
  ' "$existing"
else
  user_exists=$(has_wiki_name user)
  if [[ $user_exists == true || $existing == true ]]; then
    echo "The Wiki storage user or policy already exists. See the pilot recovery guide." >&2
    exit 1
  fi
  "${store[@]}" mc mb --ignore-existing pilot/wiki-pilot >/dev/null
  # shellcheck disable=SC2016 # Resolve credentials inside the container.
  "${store[@]}" sh -euc 'mc admin user add pilot wiki-plugin-pilot "$PILOT_WIKI_S3_SECRET" >/dev/null'
fi
if [[ $existing == false ]]; then
  "${store[@]}" mc admin policy create pilot wiki-plugin-pilot /etc/wiki-policy.json >/dev/null
fi
"${store[@]}" mc admin policy attach pilot wiki-plugin-pilot --user wiki-plugin-pilot >/dev/null
printf "%s\n" "Configured the private bucket and permissions for wiki/*."
